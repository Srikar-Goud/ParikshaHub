export function Hall() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 620 270"
      fill="none"
      stroke="#7396cf"
      strokeWidth="1.2"
      className="w-full"
    >
      <defs>
        <pattern id="grid" patternUnits="userSpaceOnUse" width="24" height="24">
          <path d="M24 0H0V24" stroke="#45618d" opacity=".4" />
        </pattern>
      </defs>
      <rect width="620" height="270" fill="url(#grid)" stroke="none" />
      <circle cx="310" cy="140" r="122" strokeDasharray="3 5" />
      <path fill="#12284d" d="M58 245V114H562V245Z" />
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          d="M0 237V146a12 12 0 0124 0V237ZM12 135V237M0 162H24M0 188H24M0 215H24"
          transform={"translate(" + (78 + i * 40) + " 0)"}
        />
      ))}
      <g stroke="#abc6ed" fill="#142e57">
        <path d="M53 114H567V104H53ZM42 245H578V251H42ZM185 243V104H435V243Z" />
        <path d="M176 98H444L310 35Z M200 92H420L310 43Z M178 98V111H442V98Z" />
        <circle cx="310" cy="73" r="12" />
        <path d="M310 65V73L316 76M310 35V5L345 13L310 20" />
        {Array.from({ length: 6 }, (_, i) => (
          <path
            key={i}
            transform={"translate(" + (193 + i * 43) + " 0)"}
            d="M0 111H19V118H16L18 231H21V240H-2V231H1L3 118H0ZM3 118H16M1 231H18M9 121V228"
          />
        ))}
        <path d="M176 240H444V246H176ZM170 246H450V252H170ZM164 252H456V258H164Z" />
      </g>
      <path d="M0 258H620M23 267H597M90 65h50m-30-8h60m300 19h60m-90-8h51" />
    </svg>
  );
}
