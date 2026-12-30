import { CATEGORY_ICON, statusTone } from '../lib/constants.js';

/**
 * The CivicLens signature: a category icon on a road-sign diamond (rotated rounded square with a
 * dark border), coloured by status: yellow waiting, blue in progress, green fixed, red rejected.
 * Used by map pins, report rows, the report form and tracking.
 */
export default function Sign({ category, status = 'reported', size = 44, label }) {
  const Icon = CATEGORY_ICON[category] ?? CATEGORY_ICON.other;
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' };
  return (
    <span className={`sign tone-${statusTone(status)}`} style={{ '--s': typeof size === 'number' ? `${size}px` : size }} {...a11y}>
      <Icon />
    </span>
  );
}
