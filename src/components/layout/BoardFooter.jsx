import { Logo } from "../ui";

export default function BoardFooter({ setPage }) {
  return (
    <footer className="board-width board-footer">
      <Logo onClick={() => setPage("home")} />
      <span>© {new Date().getFullYear()} AIRoboticsjob · Built for AI and robotics hiring</span>
    </footer>
  );
}
