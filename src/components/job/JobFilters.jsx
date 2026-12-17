import { useEffect, useRef } from "react";
import { ALL_SKILLS, EXPERIENCE_LEVEL_SUGGESTIONS, JOB_TYPE_OPTIONS } from "../../data/jobs";
import { fieldNames, workModes } from "../../utils/jobQuery";
import BoardIcon from "../ui/BoardIcon";

const groups = [
  { key: "category", label: "Field", options: fieldNames, all: "All fields" },
  { key: "mode", label: "Work mode", options: workModes, all: "All modes" },
  { key: "types", label: "Employment type", options: JOB_TYPE_OPTIONS },
  { key: "exp", label: "Experience level", options: EXPERIENCE_LEVEL_SUGGESTIONS, all: "Any experience" },
  { key: "salary", label: "Salary", options: ["Salary listed"] },
  { key: "skills", label: "Skills", options: ALL_SKILLS },
];

export default function JobFilters({ filters, setFilters, clear, count, resultLabel, open, close }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!open) return;
    const drawer = dialog.current;
    drawer.showModal();
    const desktop = window.matchMedia("(min-width: 901px)");
    const dismiss = () => { if (desktop.matches) drawer.close(); };
    desktop.addEventListener("change", dismiss);
    return () => desktop.removeEventListener("change", dismiss);
  }, [open]);

  const controls = (
    <>
      <div className="browse-filter-head">
        <h2>Filters{count > 0 && ` (${count})`}</h2>
        <button onClick={clear}>Clear all</button>
        {open && <button aria-label="Close filters" onClick={() => dialog.current.close()}><BoardIcon name="x" /></button>}
      </div>
      {groups.map(({ key, label, options, all }) => {
        const value = filters[key];
        const multiple = Array.isArray(value);
        const selected = multiple ? value.length : Number(Boolean(value));
        return (
          <details key={key} open={key === "category" || key === "mode" || key === "types" || selected > 0}>
            <summary>
              {label}{selected > 0 && ` (${selected})`}
              <BoardIcon name="chevron-down" size={15} />
            </summary>
            {(all ? ["", ...options] : options).map(option => (
              <label key={option}>
                <input type={all ? "radio" : "checkbox"} name={key} value={option}
                  checked={multiple ? value.includes(option) : all ? value === option : value}
                  onChange={event => {
                    const checked = event.target.checked;
                    let next = all ? option : checked;
                    if (multiple) next = checked ? [...value, option] : value.filter(item => item !== option);
                    setFilters(current => ({ ...current, [key]: next }));
                  }} />
                {option || all}
              </label>
            ))}
          </details>
        );
      })}
    </>
  );

  return open ? (
    <dialog id="browse-drawer" aria-label="Filter jobs" ref={dialog} className="browse-filters"
      onClose={close} onClick={event => {
        if (event.target === event.currentTarget && event.clientX < event.currentTarget.getBoundingClientRect().left) dialog.current.close();
      }}>
      {controls}
      <div className="browse-done">
        <button className="board-primary" onClick={() => dialog.current.close()}>Show {resultLabel}</button>
      </div>
    </dialog>
  ) : <aside className="browse-filters" aria-label="Filter jobs">{controls}</aside>;
}
