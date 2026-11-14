/**
 * Count characters as Unicode code points, so an emoji or a CJK character
 * counts as 1. (JavaScript's `.length` counts UTF-16 units, where many emoji
 * count as 2.)
 */
export function countChars(text: string): number {
  return Array.from(text).length;
}
