export default function BoardIcon({ name, size = 17 }) {
  return (
    <svg width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <use href={`/field-icons.svg#${name}`} />
    </svg>
  );
}
