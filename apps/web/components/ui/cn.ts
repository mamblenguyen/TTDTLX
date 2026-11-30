/** Ghép tên class, bỏ giá trị rỗng. */
export const cn = (...v: (string | false | null | undefined)[]) => v.filter(Boolean).join(' ');
