import "../../styles/board.css";

export default function PageContainer({ as: Element = "main", className = "", children }) {
  return <Element className={`board-width ${className}`}>{children}</Element>;
}
