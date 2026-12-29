/** Formats a device time value (10 s units), e.g. 3 -> "30 s", 7 -> "1 min 10 s". */
export function formatDuration(v: number): string {
  const min = Math.floor(v / 6)
  const sec = (v % 6) * 10
  return [min > 0 && `${min} min`, sec > 0 && `${sec} s`].filter(Boolean).join(' ')
}
