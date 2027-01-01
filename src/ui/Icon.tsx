const PATHS: Record<string, string> = {
  stages: 'M4 5h16M4 12h16M4 19h16M8 3v4M8 10v4M8 17v4',
  bonus: 'M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.3l6-.8z',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  farm: 'M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  // 歯車と回る矢印は、太さの違う線を組み合わせるので、下で別に描く
  gear: '',
  refresh: '',
  cloudOff: 'M3 3l18 18M8.5 6.3A6 6 0 0 1 18 8.5a4.5 4.5 0 0 1 2.3 8.4M16 18H7a4.5 4.5 0 0 1-1.4-8.8',
  down: 'M6 9l6 6 6-6',
  up: 'M18 15l-6-6-6 6',
  right: 'M9 5l7 7-7 7',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.3 9.4a2.8 2.8 0 1 1 4.2 2.5c-1 .6-1.5 1.1-1.5 2.1M12 17h.01',
  // 設定の画面の戻るボタン
  back: 'M22.5 12h-21M9.2 4.3 1.5 12l7.7 7.7',
  left: 'M15 5l-7 7 7 7',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4.5 3.5l15 17',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  backspace: 'M7.6 5.5h12.9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7.6a2 2 0 0 1-1.5-.68L1.95 13.2a1.85 1.85 0 0 1 0-2.4L6.1 6.18a2 2 0 0 1 1.5-.68zM11.7 9.5l5 5M16.7 9.5l-5 5',
  sparkle: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18',
  // 設定の目次の絵。上のバーの雲 (SOLID) と違い、線だけで描く
  sync: 'M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.6a4 4 0 0 1-.5 7.9z',
  phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM10.5 18h3',
  shop: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
};

/** 塗りつぶしの絵 (ゲームのボタンの絵と同じ作り)。重ねた形は、くり抜きになる */
const SOLID: Record<string, string> = {
  cloud: 'M7 19.5a5.5 5.5 0 0 1-.9-10.9 6.6 6.6 0 0 1 12.7 1.3A4.9 4.9 0 0 1 18 19.5z',
  cloudOk: 'M7 19.5a5.5 5.5 0 0 1-.9-10.9 6.6 6.6 0 0 1 12.7 1.3A4.9 4.9 0 0 1 18 19.5zM7.6 14.3 9.2 12.7 11 14.5 14.9 10.6 16.5 12.2 11 17.7z',
  cloudErr: 'M7 19.5a5.5 5.5 0 0 1-.9-10.9 6.6 6.6 0 0 1 12.7 1.3A4.9 4.9 0 0 1 18 19.5zM10.9 8.3h2.2v5.4h-2.2zM10.9 15.2h2.2v2.2h-2.2z',
  key: 'M8 6a6 6 0 1 0 5.65 8H15v3h3.4v-3H22v-4h-8.35A6 6 0 0 0 8 6zm0 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  copy: 'M4 2h11a1.5 1.5 0 0 1 1.5 1.5V5H9a3 3 0 0 0-3 3v9.5H4A1.5 1.5 0 0 1 2.5 16V3.5A1.5 1.5 0 0 1 4 2zM9.5 7h10A1.5 1.5 0 0 1 21 8.5v12a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 8 20.5v-12A1.5 1.5 0 0 1 9.5 7z',
  paste: 'M9 1.5h6A1.5 1.5 0 0 1 16.5 3H19a1.5 1.5 0 0 1 1.5 1.5v16A1.5 1.5 0 0 1 19 22H5a1.5 1.5 0 0 1-1.5-1.5v-16A1.5 1.5 0 0 1 5 3h2.5A1.5 1.5 0 0 1 9 1.5zM9 3.5V6h6V3.5zM7 10v2h10v-2zm0 5v2h7v-2z',
};

export type IconName = keyof typeof PATHS;

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
}

const TEETH = [0, 45, 90, 135, 180, 225, 270, 315];

export default function Icon({ name, size = 20, className, strokeWidth = 2 }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'gear' ? (
        <g strokeLinecap="butt">
          <circle cx="12" cy="12" r="6" strokeWidth="4.5" />
          {TEETH.map((a) => (
            <path key={a} d="M12 .8v3.4" strokeWidth="5" transform={`rotate(${a} 12 12)`} />
          ))}
        </g>
      ) : name === 'refresh' ? (
        <>
          <path d="M12.7 19.4h-1.5a7.5 7.5 0 1 1 7-10.1" strokeWidth="3.6" />
          <path d="m14.2 10.9 7.8-3.4-2.2 6.4z" fill="currentColor" strokeWidth=".8" />
        </>
      ) : name in SOLID ? (
        <path d={SOLID[name]} fill="currentColor" fillRule="evenodd" stroke="none" />
      ) : (
        <path d={PATHS[name]} />
      )}
    </svg>
  );
}
