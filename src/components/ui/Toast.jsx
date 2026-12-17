export default function Toast({ message, visible }) {
  return (
    <div role="status" style={{
      position: "fixed", bottom: 16, right: 16, zIndex: 2000,
      maxWidth: "calc(100% - 32px)", overflowWrap: "anywhere", pointerEvents: "none",
      background: "white", border: "1px solid var(--line, #e4e4e7)",
      borderRadius: "var(--radius, 8px)", padding: "12px 16px",
      color: "var(--ink, #18181b)", fontSize: 13, fontWeight: 500,
      opacity: visible ? 1 : 0, transition: "opacity 150ms"
    }}>{visible ? message : null}</div>
  );
}
