export default function Logo({ onClick }) {
  return (
    <button className="nav-logo-button" type="button" onClick={onClick} aria-label="airoboticsjob home">
      <img className="brand-logo" src="/logo.svg" alt="airoboticsjob" width="188" height="32" />
    </button>
  );
}
