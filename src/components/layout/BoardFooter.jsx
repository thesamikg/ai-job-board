import PageContainer from "./PageContainer";
import { Logo } from "../ui";

export default function BoardFooter({ setPage }) {
  return (
    <PageContainer as="footer" className="board-footer">
      <Logo onClick={() => setPage("home")} />
      <span>© {new Date().getFullYear()} AIRoboticsjob · Built for AI and robotics hiring</span>
    </PageContainer>
  );
}
