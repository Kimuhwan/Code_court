type Mark = "court" | "folder" | "file" | "gavel" | "record" | "arrow" | "scale" | "speaker" | "github";
const pixels: Record<Mark, string> = {
  court: "M2 7h2V6h2V5h2V4h2V3h4v1h2v1h2v1h2v1h2v3H2zM4 11h3v8H4zm6 0h4v8h-4zm7 0h3v8h-3zM3 20h18v2H3z",
  folder: "M2 5h8l2 2h10v13H2zM4 10v8h16v-8z",
  file: "M5 2h10v2h2v2h2v15H5zM7 4v15h10V9h-5V4zm2 7h6v2H9zm0 4h6v2H9z",
  gavel: "M10 2h3v2h2v2h2v2h-2v2h-2V8h-2V6H9V4h1zM7 6h2v2h2v2h2v2h-2v2H9v-2H7v-2H5V8h2zm6 7h2v2h2v2h2v2h-3v-2h-2v-2h-1zM2 17h8v3H2zM1 20h11v2H1z",
  record: "M2 4h20v5H2zm2 6h16v11H4zm5 2v2h6v-2z",
  arrow: "M12 3h3v3h3v3h3v3h2v1h-2v3h-3v3h-3v3h-3v-4h3v-3h2v-1H1v-4h16V9h-2V7h-3z",
  scale: "M10 2h4v3h7v2h-2v2h1v3h1v2h1v2h-8v-2h1v-2h1V9h1V7h-4v13h5v2H6v-2h5V7H7v2h1v3h1v2h1v2H2v-2h1v-2h1V9h1V7H3V5h7z",
  speaker: "M2 9h4V7h2V5h2V3h2v18h-2v-2H8v-2H6v-2H2zm13-2h2v2h2v6h-2v2h-2v-3h2v-4h-2zm4-4h2v3h2v12h-2v3h-2v-4h2V7h-2z",
  github: "M4 2h2v1h2v2h8V3h2V2h2v6h1v5h-1v2h-2v1h-3v2h1v4H9v-3H6v-1H4v-2H2v-2h3v1h1v2h3v-1H6v-1H4v-2H3V8h1zM6 9v3h2V9zm10 0v3h2V9z",
};
export function Icon({ name, size = 20 }: { name: Mark; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges" fill="currentColor"><path fillRule="evenodd" d={pixels[name]} /></svg>;
}

export function CourthouseArt() {
  return <svg aria-hidden="true" viewBox="0 0 204 100" className="courthouse-art" shapeRendering="crispEdges">
    <defs>
      <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 4 4 0" stroke="#65776e" strokeWidth="1"/></pattern>
      <pattern id="bricks" width="12" height="6" patternUnits="userSpaceOnUse"><path d="M0 0h12M0 3h12M3 0v3m6 0v3" fill="none" stroke="#434c45" strokeWidth="1"/></pattern>
    </defs>
    <g fill="#aca477"><path d="M14 31h2v-3h2v3h3v2h-3v3h-2v-3h-2zm163-13h2v-3h2v3h3v2h-3v3h-2v-3h-2zM27 58h2v2h-2zm124-48h2v2h-2zM13 75h2v2h-2z"/></g>
    <path fill="#586258" d="M14 65h30v-5h13v28H14zm138-6h13v8h27v22h-40z"/><path fill="url(#bricks)" d="M14 65h43v23H14zm139 2h39v22h-39z"/>
    <path fill="#323c37" d="M45 42h126v45H45z"/><path fill="url(#hatch)" d="M45 42h126v45H45z"/>
    <path fill="#c8ba90" d="M39 41h8v-3h9v-4h10v-4h10v-4h10v-4h10v-4h9v-4h6v4h9v4h10v4h10v4h10v4h10v4h9v3h8v5H39z"/>
    <path fill="#756f56" d="M47 41h9v-3h10v-4h10v-4h10v-4h10v-4h9v-3h6v3h9v4h10v4h10v4h10v4h10v3h8v2H47z"/>
    <path fill="#a39976" d="M68 38h8v-3h10v-4h10v-4h9v-3h6v3h9v4h10v4h10v3h7v2H68z"/>
    <path fill="#454d40" d="M105 28h6v2h3v6h-3v2h-6v-2h-3v-6h3z"/><path fill="#d7c99c" d="M106 30h4v2h2v2h-2v2h-4v-2h-2v-2h2z"/>
    <path fill="#dfd2aa" d="M36 45h144v3H36z"/><path fill="#827e66" d="M39 48h138v4H39z"/>
    {[46, 66, 86, 109, 129, 149].map(x => <g key={x} transform={`translate(${x},0)`}>
      <path fill="#ded0a6" d="M0 52h15v3h-2v2h-2v24h2v3h3v3H0v-3h2v-3h2V57H2v-2H0z"/>
      <path fill="#a49977" d="M3 55h10v2H3zm3 3h1v23H6zm3 0h2v23H9zm-6 25h10v2H3z"/>
    </g>)}
    <path fill="#bbb292" d="M39 87h137v3H39zm-5 4h148v3H34zm-7 5h161v3H27z"/>
    <path fill="#6d7565" d="M38 90h139v1H38zm-5 4h150v2H33z"/>
    <path fill="#c4ad70" d="M107 14V3h2v1h11v5h-11v5z"/>
  </svg>;
}
