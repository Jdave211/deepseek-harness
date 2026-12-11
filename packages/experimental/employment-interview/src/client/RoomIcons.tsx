/** Inline room marks the shared icon set does not provide. */

/**
 * Render the Google Meet product mark.
 *
 * The wheel geometry is the public-domain 2020 product icon from Wikimedia Commons; Google and Meet are
 * trademarks of Google LLC.
 * @param props.size - rendered mark width in pixels.
 * @returns the brand mark.
 */
export function MeetMark({ size = 32 }: { readonly size?: number }) {
  return <svg width={size} height={size * 72 / 87.5} viewBox="0 0 87.5 72" fill="none" aria-hidden="true">
    <path fill="#00832d" d="M49.5 36l8.53 9.75 11.47 7.33 2-17.02-2-16.64-11.69 6.44z"/>
    <path fill="#0066da" d="M0 51.5V66c0 3.315 2.685 6 6 6h14.5l3-10.96-3-9.54-9.95-3z"/>
    <path fill="#e94235" d="M20.5 0L0 20.5l10.55 3 9.95-3 2.95-9.41z"/>
    <path fill="#2684fc" d="M20.5 20.5H0v31h20.5z"/>
    <path fill="#00ac47" d="M82.6 8.68L69.5 19.42v33.66l13.16 10.79c1.97 1.54 4.85.135 4.85-2.37V11c0-2.535-2.945-3.925-4.91-2.32zM49.5 36v15.5h-29V72h43c3.315 0 6-2.685 6-6V53.08z"/>
    <path fill="#ffba00" d="M63.5 0h-43v20.5h29V36l20-16.57V6c0-3.315-2.685-6-6-6z"/>
  </svg>
}

/**
 * Render a filled video-camera outline for the call controls.
 * @param props.size - rendered square size in pixels.
 * @returns the camera icon.
 */
export function CameraMark({ size = 18 }: { readonly size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="2.5" y="6.5" width="13" height="11" rx="2.5" fill="currentColor"/>
    <path d="M16.5 10.6 21.5 8v8l-5-2.6v-2.8Z" fill="currentColor"/>
  </svg>
}
