export const richPrefix = "quill:v1:";

export function validRich(value: unknown, limit = 2000, optional = false) {
  if (typeof value !== "string") return false;
  let text = value;
  if (value.startsWith(richPrefix)) {
    if (value.length > limit * 64) return false;
    text = value.slice(richPrefix.length)
      .replace(/<\/(?:p|li)>/g, "\n")
      .replace(/<\/?(?:p|strong|em|u|s|ul|ol|li|br)>/g, "");
    if (text.includes("<")) return false;
    text = text.replace(/&nbsp;/g, " ").replace(/&(amp|lt|gt|quot);/g, "_").replace(/\n$/, "");
  }
  return (optional || !!text.trim()) && text.length <= limit;
}
