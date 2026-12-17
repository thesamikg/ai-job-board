import { useRef } from "react";
import BoardIcon from "../ui/BoardIcon";
import "../../styles/workspace.css";

export function Metrics({ items }) {
  return (
    <dl className="workspace-metrics">
      {items.map(({ label, icon, count }) => (
        <div key={label}>
          <dt><BoardIcon name={icon} size={17} />{label}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
  );
}

export function WorkspaceTabs({ label, tabs, selected, onSelect, children }) {
  const buttons = useRef([]);
  function navigate(event) {
    const next = {
      ArrowLeft: (selected + tabs.length - 1) % tabs.length,
      ArrowRight: (selected + 1) % tabs.length,
      Home: 0, End: tabs.length - 1,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    onSelect(next);
    buttons.current[next].focus();
  }

  return (
    <>
      <div className="workspace-tabs" role="tablist" aria-label={label}>
        {tabs.map(({ id, label, count }, i) => (
          <button key={id} id={id + "-tab"} role="tab" aria-selected={i === selected}
            aria-controls={id + "-panel"} tabIndex={i === selected ? 0 : -1}
            ref={node => { buttons.current[i] = node; }}
            onKeyDown={navigate} onClick={() => onSelect(i)}>
            {label}{count != null && ` (${count})`}
          </button>
        ))}
      </div>
      {tabs.map(({ id }, i) => (
        <section key={id} id={id + "-panel"} role="tabpanel" aria-labelledby={id + "-tab"}
          hidden={i !== selected} tabIndex={0}>
          {i === selected && children}
        </section>
      ))}
    </>
  );
}
