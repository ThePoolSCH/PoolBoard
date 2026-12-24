/** Canvas colours; keep in step with styles.css. */
export const T = {
  bg: '#141d1a', bgAlt: '#111916', panel: '#1b2723', line: '#24322d', lineStrong: '#3a4d46', text: '#e8ede6', dim: '#93a59c',
  chalk: '#86c3dc', play: '#f2c230', bad: '#ef7a68', font: '"Barlow Semi Condensed", sans-serif',
}
export const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0')
