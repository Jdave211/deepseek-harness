"""Fixed Office operations over supplied bytes; no model code or filesystem destination is executed."""
import base64
import csv
import io
import json
import math
import os
import re
import sys
import warnings
import zipfile
from copy import copy


def require(test, message):
    if not test:
        raise ValueError(message)


def check_zip(data, limits):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        require(len(entries) <= 2000, "The Office package contains too many entries.")
        require(sum(item.file_size for item in entries) <= limits["maxDecodedBytes"], "The decoded Office package is too large.")
        require(not any("vbaProject" in item.filename or item.filename.startswith("_xmlsignatures/") for item in entries),
                "Use an unsigned, macro-free Office document.")


def source_bytes(request):
    data = request.get("sourceBytes")
    if data is None:
        return None
    require(isinstance(data, str), "The source encoding is invalid.")
    return base64.b64decode(data, validate=True)


def cell_value(value):
    if isinstance(value, dict):
        require(set(value) == {"formula"} and isinstance(value["formula"], str) and value["formula"].startswith("="), "Use a formula object beginning with =.")
        return value["formula"], "f"
    require(value is None or isinstance(value, (str, bool, int, float)), "Use a string, number, boolean, null or formula object for a cell.")
    if isinstance(value, float):
        require(math.isfinite(value), "Cell numbers must be finite.")
    if isinstance(value, str):
        return value, "s"
    return value, None


def load_workbook(request):
    from openpyxl import Workbook, load_workbook as load
    data = source_bytes(request)
    if data is None:
        return Workbook()
    extension = os.path.splitext(request["input"])[1].lower()
    if extension == ".csv":
        workbook = Workbook()
        rows = list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))
        require(sum(len(row) for row in rows) <= request["limits"]["maxCells"], "The CSV exceeds the cell limit. Split it into smaller files.")
        for row in rows:
            workbook.active.append(row)
        # CSV text never becomes an executable spreadsheet formula through import.
        for row in workbook.active:
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"
        return workbook
    require(extension == ".xlsx", "Use XLSX or UTF-8 CSV. Convert legacy Excel files first.")
    check_zip(data, request["limits"])
    return load(io.BytesIO(data), data_only=False, keep_links=True)


def bounds(sheet, value, limit):
    from openpyxl.utils.cell import range_boundaries
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z]{1,3}[1-9][0-9]*(?::[A-Za-z]{1,3}[1-9][0-9]*)?", value), "Use a bounded A1 cell range.")
    c0, r0, c1, r1 = range_boundaries(value)
    require(c1 <= 16384 and r1 <= 1048576 and c0 <= c1 and r0 <= r1, "The range is outside Excel's limits.")
    require((c1 - c0 + 1) * (r1 - r0 + 1) <= limit, "The range exceeds the configured cell limit. Choose a smaller range.")
    return c0, r0, c1, r1


def read_spreadsheet(request):
    from openpyxl.utils.cell import get_column_letter
    workbook = load_workbook(request)
    try:
        name = request.get("sheet", workbook.active.title)
        require(name in workbook.sheetnames, "The sheet was not found. Use a sheet name from the workbook list.")
        sheet = workbook[name]
        area = request.get("range", f"A1:{get_column_letter(min(sheet.max_column, 20))}{min(sheet.max_row, 50)}")
        c0, r0, c1, r1 = bounds(sheet, area, request["limits"]["maxCells"])
        rows = []
        for row in sheet.iter_rows(min_row=r0, max_row=r1, min_col=c0, max_col=c1):
            values = []
            for cell in row:
                value = cell.value
                if cell.data_type == "f":
                    value = {"formula": value}
                elif value is not None and not isinstance(value, (str, bool, int, float)):
                    value = str(value)
                values.append(value)
            rows.append(values)
        return {"format": "spreadsheet", "sheets": workbook.sheetnames, "sheet": name, "range": area, "rows": rows,
                "usedRows": sheet.max_row, "usedColumns": sheet.max_column, "charts": len(sheet._charts),
                "mergedRanges": [str(item) for item in sheet.merged_cells.ranges][:100],
                "formulaResults": "Formula expressions are retained; use document_recalculate for current values.",
                "truncated": r1 < sheet.max_row or c1 < sheet.max_column}
    finally:
        workbook.close()


def row_snapshot(sheet, row, max_column):
    return [(cell.value, cell.data_type, copy(cell._style), copy(cell.hyperlink), copy(cell.comment), cell.coordinate)
            for cell in sheet.iter_rows(min_row=row, max_row=row, max_col=max_column).__next__()]


def write_snapshot(sheet, number, snapshot):
    from openpyxl.formula.translate import Translator
    for column, (value, data_type, style, hyperlink, comment, origin) in enumerate(snapshot, 1):
        cell = sheet.cell(number, column)
        if data_type == "f" and value is not None:
            value = Translator(value, origin=origin).translate_formula(cell.coordinate)
        cell.value = value
        cell.data_type = data_type
        cell._style = copy(style)
        cell.hyperlink = copy(hyperlink)
        cell.comment = copy(comment)


def key(value):
    require(not isinstance(value, str) or not value.startswith("="), "Sort keys must be values, not formula expressions.")
    if value is None:
        return (2, "")
    if isinstance(value, (int, float)):
        return (0, value)
    try:
        return (0, float(value))
    except (ValueError, TypeError):
        return (1, str(value).casefold())


def edit_spreadsheet(request):
    from openpyxl.styles import PatternFill
    from openpyxl.chart import BarChart, LineChart, PieChart, Reference
    from openpyxl.workbook.properties import CalcProperties
    workbook = load_workbook(request)
    reports, notices, changed = [], [], 0
    try:
        operations = request.get("operations")
        require(isinstance(operations, list) and operations, "Provide spreadsheet operations.")
        output_csv = request["output"].lower().endswith(".csv")
        for operation in operations:
            op = operation.get("op")
            require(op in ["set_cells", "append_rows", "sort", "filter", "deduplicate", "chart"], "Unsupported spreadsheet operation.")
            name = operation.get("sheet", workbook.active.title)
            if name not in workbook.sheetnames:
                require(op in ["set_cells", "append_rows"], "The sheet does not exist.")
                if len(workbook.sheetnames) == 1 and workbook.active.max_row == 1 and workbook.active.max_column == 1 and workbook.active.cell(1, 1).value is None:
                    workbook.active.title = name
                else:
                    workbook.create_sheet(name)
            sheet = workbook[name]
            if op in ["set_cells", "append_rows"]:
                rows = operation.get("values")
                require(isinstance(rows, list) and all(isinstance(row, list) for row in rows), "Cell writes require a matrix of values.")
                count = sum(len(row) for row in rows)
                changed += count
                require(changed <= request["limits"]["maxCells"], "The edit exceeds the cell limit.")
                if op == "append_rows":
                    row0 = max([cell.row for cell in sheet._cells.values() if cell.value is not None] or [0]) + 1
                    col0 = 1
                else:
                    col0, row0, col1, row1 = bounds(sheet, operation.get("range", "A1"), request["limits"]["maxCells"])
                    if ":" in operation.get("range", ""):
                        require(len(rows) == row1 - row0 + 1 and all(len(row) == col1 - col0 + 1 for row in rows), "The value matrix must match the selected rectangle.")
                require(row0 + len(rows) - 1 <= 1048576 and col0 + max([len(row) for row in rows] or [0]) - 1 <= 16384, "Cell writes exceed Excel's limits.")
                for r, row in enumerate(rows, row0):
                    for c, value in enumerate(row, col0):
                        cell = sheet.cell(r, c)
                        content, data_type = cell_value(value)
                        cell.value = content
                        if data_type:
                            cell.data_type = data_type
                        if "numberFormat" in operation:
                            cell.number_format = operation["numberFormat"]
                        if "bold" in operation:
                            font = copy(cell.font)
                            font.bold = operation["bold"]
                            cell.font = font
                        if "fill" in operation:
                            require(re.fullmatch(r"[0-9a-fA-F]{6}", operation["fill"]), "Use a six-digit RGB fill.")
                            cell.fill = PatternFill("solid", fgColor=operation["fill"])
                reports.append({"op": op, "sheet": name, "cells": count})
                continue
            c0, r0, c1, r1 = bounds(sheet, operation.get("range"), request["limits"]["maxCells"])
            changed += (c1 - c0 + 1) * (r1 - r0 + 1)
            require(changed <= request["limits"]["maxCells"], "The operations exceed the total cell limit.")
            if op == "chart":
                require(not output_csv, "Charts require XLSX output.")
                require(c1 > c0 and r1 > r0, "Charts need a category column, a data column and a header row.")
                chart_type = operation.get("chartType", "bar")
                require(chart_type in ["bar", "line", "pie"], "Choose bar, line or pie charts.")
                chart = {"bar": BarChart, "line": LineChart, "pie": PieChart}[chart_type]()
                chart.title = operation.get("title", "Application overview")
                chart.add_data(Reference(sheet, min_col=c0 + 1, max_col=c1, min_row=r0, max_row=r1), titles_from_data=True)
                chart.set_categories(Reference(sheet, min_col=c0, min_row=r0 + 1, max_row=r1))
                anchor = operation.get("anchor", "H2")
                bounds(sheet, anchor, 1)
                sheet.add_chart(chart, anchor)
                reports.append({"op": op, "sheet": name, "chartType": chart_type})
                continue
            headers = operation.get("headerRows", 1)
            require(isinstance(headers, int) and 0 <= headers <= r1 - r0 + 1, "Invalid number of header rows.")
            if op == "filter":
                column = operation.get("column")
                choices = operation.get("filterValues")
                require(isinstance(column, int) and c0 <= column <= c1 and isinstance(choices, list), "Filters need a column within the range and filterValues.")
                sheet.auto_filter.ref = operation["range"]
                sheet.auto_filter.filterColumn = [item for item in sheet.auto_filter.filterColumn if item.colId != column - c0]
                sheet.auto_filter.add_filter_column(column - c0, choices)
                visible = 0
                for row in range(r0 + headers, r1 + 1):
                    value = sheet.cell(row, column).value
                    keep = str(value if value is not None else "") in choices
                    sheet.row_dimensions[row].hidden = not keep
                    visible += int(keep)
                reports.append({"op": op, "sheet": name, "visibleRows": visible})
                continue
            require(c0 == 1 and c1 == sheet.max_column, "Sort and deduplicate require all record columns to keep row fields aligned.")
            require(not any(not (item.max_row < r0 or item.min_row > r1) for item in sheet.merged_cells.ranges), "Unmerge cells in the selected rows before sorting or deduplicating.")
            columns = operation.get("columns", list(range(c0, c1 + 1)))
            require(columns and all(isinstance(column, int) and c0 <= column <= c1 for column in columns), "Choose valid record columns.")
            rows = [(row_snapshot(sheet, row, c1), copy(sheet.row_dimensions[row])) for row in range(r0 + headers, r1 + 1)]
            if op == "sort":
                rows.sort(key=lambda item: tuple(key(item[0][column - 1][0]) for column in columns), reverse=operation.get("descending", False))
            else:
                kept, seen = [], set()
                for item in rows:
                    identity = json.dumps([item[0][column - 1][0] for column in columns], default=str, ensure_ascii=False)
                    if identity not in seen:
                        kept.append(item)
                        seen.add(identity)
                rows = kept
            for index, (snapshot, dimension) in enumerate(rows, r0 + headers):
                write_snapshot(sheet, index, snapshot)
                dimension.index = index
                sheet.row_dimensions[index] = dimension
            for row in range(r0 + headers + len(rows), r1 + 1):
                for column in range(1, c1 + 1):
                    sheet.cell(row, column).value = None
            notices.append("Row operations retain the selected record fields and translate moved formulas; review cross-row references and existing filters.")
            reports.append({"op": op, "sheet": name, "rows": len(rows)})
        workbook.calculation = CalcProperties(fullCalcOnLoad=True, forceFullCalc=True)
        if output_csv:
            require(len(workbook.sheetnames) == 1 or "exportSheet" in request, "CSV export needs exportSheet for a workbook with multiple sheets.")
            name = request.get("exportSheet", workbook.active.title)
            require(name in workbook.sheetnames, "The CSV export sheet does not exist.")
            sheet = workbook[name]
            stream = io.StringIO(newline="")
            writer = csv.writer(stream)
            for row in sheet.iter_rows():
                values = []
                for cell in row:
                    value = cell.value
                    if isinstance(value, str) and value.startswith(("=", "+", "-", "@", "\t", "\r")):
                        value = "'" + value
                    values.append(value)
                writer.writerow(values)
            data = stream.getvalue().encode("utf-8-sig")
            notices.append("CSV exports the selected sheet only. Formatting, charts and formula execution are unavailable; formula-like text is escaped.")
        else:
            stream = io.BytesIO()
            workbook.save(stream)
            data = stream.getvalue()
            # Reopen the exact bytes before publication so broken XML never becomes a successful result.
            from openpyxl import load_workbook as load
            checked = load(io.BytesIO(data), data_only=False)
            checked.close()
        return {"format": "spreadsheet", "operations": reports, "sheets": workbook.sheetnames,
                "warnings": list(dict.fromkeys(notices)), "recalculationRequired": not output_csv}, data
    finally:
        workbook.close()


def read_presentation(request):
    from pptx import Presentation
    data = source_bytes(request)
    check_zip(data, request["limits"])
    presentation = Presentation(io.BytesIO(data))
    offset, limit = request.get("offset", 0), request.get("limit", 10)
    require(isinstance(offset, int) and offset >= 0 and isinstance(limit, int) and 1 <= limit <= request["limits"]["maxSlides"], "Choose a bounded slide window.")
    slides = []
    for index in range(offset, min(len(presentation.slides), offset + limit)):
        slide = presentation.slides[index]
        text = [shape.text for shape in slide.shapes if shape.has_text_frame]
        for shape in slide.shapes:
            if shape.has_table:
                text.extend(" | ".join(cell.text for cell in row.cells) for row in shape.table.rows)
        notes = slide.notes_slide.notes_text_frame.text if slide.has_notes_slide else ""
        slides.append({"page": index + 1, "text": text, "notes": notes})
    return {"format": "pptx", "totalSlides": len(presentation.slides), "slides": slides,
            "nextOffset": offset + len(slides) if offset + len(slides) < len(presentation.slides) else None}


def create_presentation(request):
    from pptx import Presentation
    from pptx.util import Inches, Pt
    from pptx.dml.color import RGBColor
    presentation = Presentation()
    presentation.slide_width, presentation.slide_height = Inches(13.333), Inches(7.5)
    require(isinstance(request.get("slides"), list) and 1 <= len(request["slides"]) <= request["limits"]["maxSlides"], "Choose a bounded slide count.")
    for content in request["slides"]:
        require(isinstance(content.get("title"), str) and isinstance(content.get("bullets"), list), "Slides need titles and bullet text.")
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        title = slide.shapes.add_textbox(Inches(0.65), Inches(0.5), Inches(12), Inches(1.0)).text_frame
        title.text = content["title"]
        title.fit_text(font_family="Noto Sans", max_size=30, font_file=request["fontFile"], bold=False)
        for paragraph in title.paragraphs:
            paragraph.font.color.rgb = RGBColor.from_string("17212B")
        body = slide.shapes.add_textbox(Inches(0.8), Inches(1.7), Inches(11.6), Inches(4.8)).text_frame
        body.word_wrap = True
        for index, bullet in enumerate(content["bullets"]):
            paragraph = body.paragraphs[0] if index == 0 else body.add_paragraph()
            paragraph.text = "• " + bullet
            paragraph.space_after = Pt(16)
        if content["bullets"]:
            body.fit_text(font_family="Noto Sans", max_size=22, font_file=request["fontFile"])
            require(all(run.font.size is None or run.font.size >= Pt(14) for paragraph in body.paragraphs for run in paragraph.runs), "The slide content needs a font smaller than 14 pt. Split it into more slides.")
        if content.get("notes"):
            slide.notes_slide.notes_text_frame.text = content["notes"]
    stream = io.BytesIO()
    presentation.save(stream)
    data = stream.getvalue()
    checked = Presentation(io.BytesIO(data))
    require(len(checked.slides) == len(request["slides"]), "Presentation verification failed.")
    return {"format": "pptx", "slides": len(checked.slides), "warnings": ["Render every slide before sharing; presentation content remains editable."]}, data


try:
    raw = sys.stdin.buffer.read(100000001)
    require(len(raw) <= 100000000, "The Office request is too large.")
    request = json.loads(raw)
    require(isinstance(request, dict) and isinstance(request.get("limits"), dict), "Invalid Office request.")
    limits = request["limits"]
    for key_name in ["maxCells", "maxCharacters", "maxDecodedBytes", "maxSlides", "maxOutputBytes"]:
        require(isinstance(limits.get(key_name), int) and limits[key_name] > 0, "Invalid Office processing limits.")
    file_bytes = None
    with warnings.catch_warnings(record=True) as observed:
        warnings.simplefilter("always")
        if request.get("op") == "spreadsheet_read":
            value = read_spreadsheet(request)
        elif request.get("op") == "spreadsheet_edit":
            value, file_bytes = edit_spreadsheet(request)
        elif request.get("op") == "presentation_read":
            value = read_presentation(request)
        elif request.get("op") == "presentation_create":
            value, file_bytes = create_presentation(request)
        else:
            raise ValueError("Unknown Office operation.")
        require(not any(re.search(r"will be removed|will be lost|not supported", str(item.message), re.I) for item in observed),
                "This workbook contains unsupported features that would be removed. Use a simpler copy or another editor.")
    require(len(json.dumps(value, ensure_ascii=False)) <= limits["maxCharacters"], "The result is too large. Choose a smaller range or fewer slides.")
    response = {"ok": True, "value": value}
    if file_bytes is not None:
        require(len(file_bytes) <= limits["maxOutputBytes"], "The output exceeds the byte limit.")
        response["fileBytes"] = base64.b64encode(file_bytes).decode("ascii")
    print(json.dumps(response, ensure_ascii=False))
except Exception as error:
    message = "Office processing failed. Check the file format, range, and installed local Office runtime."
    if isinstance(error, ValueError) and not isinstance(error, (json.JSONDecodeError, UnicodeError)):
        message = str(error)[:1000]
    print(json.dumps({"ok": False, "error": message}))
    sys.exit(1)
