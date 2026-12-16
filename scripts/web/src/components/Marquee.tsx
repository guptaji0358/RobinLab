const ROW_1 = ['Python', 'C++', 'PySide6', 'Qt', 'JavaScript', 'Pandas', 'MySQL', 'Git'];
const ROW_2 = ['Build', 'Learn', 'Break', 'Fix', 'Create', 'Repeat'];

export default function Marquee() {
  return (
    <div className="fx-marquee" aria-hidden="true">
      <div className="fx-row">
        {ROW_1.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="fx-row">
        {ROW_2.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
    </div>
  );
}
