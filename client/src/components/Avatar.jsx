// Initials in a tinted circle. The tint is picked from the name so each
// person keeps the same colour.
const TINTS = ["teal", "violet", "amber", "lime", "sky", "rose"];

function initialsOf(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

function tintOf(name = "") {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

function Avatar({ name, size = "md" }) {
  return (
    <span className={`avatar avatar-${size} avatar-${tintOf(name)}`} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

export default Avatar;
