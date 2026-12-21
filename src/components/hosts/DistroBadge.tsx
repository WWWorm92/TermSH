import {
  siUbuntu,
  siDebian,
  siAlpinelinux,
  siArchlinux,
  siManjaro,
  siFedora,
  siCentos,
  siRedhat,
  siRockylinux,
  siAlmalinux,
  siOpensuse,
  siKalilinux,
  siLinuxmint,
  siPopos,
  siElementary,
  siNixos,
  siGentoo,
  siVoidlinux,
  siSlackware,
  siRaspberrypi,
  siEndeavouros,
  siLinux,
  type SimpleIcon,
} from "simple-icons";
import { Host } from "../../lib/api";

// ══════════════════════════════════════════════════════════════════════════════
// Distro Types & Metadata powered by official Simple Icons
// ══════════════════════════════════════════════════════════════════════════════

export type DistroType =
  | "ubuntu"
  | "debian"
  | "alpine"
  | "arch"
  | "manjaro"
  | "endeavour"
  | "fedora"
  | "centos"
  | "rhel"
  | "rocky"
  | "almalinux"
  | "opensuse"
  | "kali"
  | "mint"
  | "popos"
  | "elementary"
  | "nixos"
  | "gentoo"
  | "void"
  | "slackware"
  | "raspbian"
  | "amazon"
  | "linux"
  | "windows"
  | "macos"
  | "freebsd"
  | "openbsd"
  | "netbsd"
  | "openwrt"
  | "esxi"
  | "routeros"
  | "keenetic"
  | "cisco"
  | "edgeos"
  | "unifi"
  | "pfsense"
  | "opnsense"
  | "synology"
  | "qnap"
  | "proxmox"
  | "truenas"
  | "generic";

interface DistroMeta {
  type: DistroType;
  label: string;
  icon: Pick<SimpleIcon, 'path'>;
  bgColor: string;
}

const DISTRO_MAP: Record<DistroType, DistroMeta> = {
  windows: { type: "windows", label: "Windows", bgColor: "#0078d4", icon: { path: "M2 3 11 2V11H2ZM13 2 22 1V11H13ZM2 13H11V22L2 21ZM13 13H22V23L13 22Z" } },
  macos: { type: "macos", label: "macOS", bgColor: "#555563", icon: { path: "M3 3H21V17H3ZM5 5V15H19V5ZM10 18H14V20H18V22H6V20H10Z" } },
  freebsd: { type: "freebsd", label: "FreeBSD", bgColor: "#ab2b28", icon: { path: "M4 2 9 6A9 9 0 0 1 15 6L20 2 19 9A9 9 0 1 1 5 9Z" } },
  openbsd: { type: "openbsd", label: "OpenBSD", bgColor: "#c68d18", icon: { path: "M12 1 15 7 22 5 19 12 23 17 16 18 12 23 8 18 1 17 5 12 2 5 9 7Z" } },
  netbsd: { type: "netbsd", label: "NetBSD", bgColor: "#d46b20", icon: { path: "M4 2H6V23H4ZM7 3 22 7 7 13Z" } },
  openwrt: { type: "openwrt", label: "OpenWrt", bgColor: "#1685a9", icon: { path: "M2 15H22V21H2ZM5 17H7V19H5ZM9 17H11V19H9ZM12 3 22 12H18L12 7 6 12H2Z" } },
  esxi: { type: "esxi", label: "VMware ESXi", bgColor: "#58758a", icon: { path: "M2 3H14V15H2ZM10 9H22V21H10ZM12 11V19H20V11Z" } },
  routeros: { type: "routeros", label: "MikroTik RouterOS", bgColor: "#b83e46", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  keenetic: { type: "keenetic", label: "KeeneticOS", bgColor: "#3698ad", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  cisco: { type: "cisco", label: "Cisco IOS / IOS XE", bgColor: "#1688ae", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  edgeos: { type: "edgeos", label: "Ubiquiti EdgeOS", bgColor: "#367bc2", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  unifi: { type: "unifi", label: "UniFi OS", bgColor: "#176bd1", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  pfsense: { type: "pfsense", label: "pfSense", bgColor: "#485b70", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  opnsense: { type: "opnsense", label: "OPNsense", bgColor: "#e45c28", icon: { path: "M2 14H22V21H2ZM4 16V19H7V16ZM9 16V19H12V16ZM11 3H13V12H11ZM5 7H7V12H5ZM17 7H19V12H17Z" } },
  synology: { type: "synology", label: "Synology DSM", bgColor: "#555d68", icon: { path: "M3 2H21V10H3ZM3 12H21V22H3ZM5 4V8H8V4ZM5 14V20H8V14Z" } },
  qnap: { type: "qnap", label: "QNAP QTS", bgColor: "#2861a2", icon: { path: "M3 2H21V10H3ZM3 12H21V22H3ZM5 4V8H8V4ZM5 14V20H8V14Z" } },
  proxmox: { type: "proxmox", label: "Proxmox VE", bgColor: "#e57820", icon: { path: "M3 2H21V10H3ZM3 12H21V22H3ZM5 4V8H8V4ZM5 14V20H8V14Z" } },
  truenas: { type: "truenas", label: "TrueNAS", bgColor: "#2089b5", icon: { path: "M3 2H21V10H3ZM3 12H21V22H3ZM5 4V8H8V4ZM5 14V20H8V14Z" } },
  ubuntu: {
    type: "ubuntu",
    label: siUbuntu.title,
    icon: siUbuntu,
    bgColor: `#${siUbuntu.hex}`,
  },
  debian: {
    type: "debian",
    label: siDebian.title,
    icon: siDebian,
    bgColor: `#${siDebian.hex}`,
  },
  alpine: {
    type: "alpine",
    label: siAlpinelinux.title,
    icon: siAlpinelinux,
    bgColor: `#${siAlpinelinux.hex}`,
  },
  arch: {
    type: "arch",
    label: siArchlinux.title,
    icon: siArchlinux,
    bgColor: `#${siArchlinux.hex}`,
  },
  manjaro: {
    type: "manjaro",
    label: siManjaro.title,
    icon: siManjaro,
    bgColor: `#${siManjaro.hex}`,
  },
  endeavour: {
    type: "endeavour",
    label: siEndeavouros.title,
    icon: siEndeavouros,
    bgColor: `#${siEndeavouros.hex}`,
  },
  fedora: {
    type: "fedora",
    label: siFedora.title,
    icon: siFedora,
    bgColor: `#${siFedora.hex}`,
  },
  centos: {
    type: "centos",
    label: siCentos.title,
    icon: siCentos,
    bgColor: `#${siCentos.hex}`,
  },
  rhel: {
    type: "rhel",
    label: siRedhat.title,
    icon: siRedhat,
    bgColor: `#${siRedhat.hex}`,
  },
  rocky: {
    type: "rocky",
    label: siRockylinux.title,
    icon: siRockylinux,
    bgColor: `#${siRockylinux.hex}`,
  },
  almalinux: {
    type: "almalinux",
    label: siAlmalinux.title,
    icon: siAlmalinux,
    bgColor: `#${siAlmalinux.hex}`,
  },
  opensuse: {
    type: "opensuse",
    label: siOpensuse.title,
    icon: siOpensuse,
    bgColor: `#${siOpensuse.hex}`,
  },
  kali: {
    type: "kali",
    label: siKalilinux.title,
    icon: siKalilinux,
    bgColor: `#${siKalilinux.hex}`,
  },
  mint: {
    type: "mint",
    label: siLinuxmint.title,
    icon: siLinuxmint,
    bgColor: `#${siLinuxmint.hex}`,
  },
  popos: {
    type: "popos",
    label: siPopos.title,
    icon: siPopos,
    bgColor: `#${siPopos.hex}`,
  },
  elementary: {
    type: "elementary",
    label: siElementary.title,
    icon: siElementary,
    bgColor: `#${siElementary.hex}`,
  },
  nixos: {
    type: "nixos",
    label: siNixos.title,
    icon: siNixos,
    bgColor: `#${siNixos.hex}`,
  },
  gentoo: {
    type: "gentoo",
    label: siGentoo.title,
    icon: siGentoo,
    bgColor: `#${siGentoo.hex}`,
  },
  void: {
    type: "void",
    label: siVoidlinux.title,
    icon: siVoidlinux,
    bgColor: `#${siVoidlinux.hex}`,
  },
  slackware: {
    type: "slackware",
    label: siSlackware.title,
    icon: siSlackware,
    bgColor: `#${siSlackware.hex}`,
  },
  raspbian: {
    type: "raspbian",
    label: siRaspberrypi.title,
    icon: siRaspberrypi,
    bgColor: `#${siRaspberrypi.hex}`,
  },
  amazon: {
    type: "amazon",
    label: "Amazon Linux",
    icon: siLinux,
    bgColor: "#FF9900",
  },
  linux: {
    type: "linux",
    label: "Linux",
    icon: siLinux,
    bgColor: "#2563eb",
  },
  generic: {
    type: "generic",
    label: "Unknown OS",
    icon: { path: "M3 3H21V10H3ZM3 12H21V19H3ZM5 5V8H8V5ZM5 14V17H8V14Z" },
    bgColor: "#626270",
  },
};

export const DISTRO_OPTIONS: { id: string; label: string }[] = [
  { id: "", label: "Auto-detect on SSH login" },
  { id: "windows", label: "Windows" },
  { id: "macos", label: "macOS" },
  { id: "freebsd", label: "FreeBSD" },
  { id: "openbsd", label: "OpenBSD" },
  { id: "netbsd", label: "NetBSD" },
  { id: "openwrt", label: "OpenWrt" },
  { id: "esxi", label: "VMware ESXi" },
  { id: "routeros", label: "MikroTik RouterOS" },
  { id: "keenetic", label: "KeeneticOS" },
  { id: "cisco", label: "Cisco IOS / IOS XE" },
  { id: "edgeos", label: "Ubiquiti EdgeOS" },
  { id: "unifi", label: "UniFi OS" },
  { id: "pfsense", label: "pfSense" },
  { id: "opnsense", label: "OPNsense" },
  { id: "synology", label: "Synology DSM" },
  { id: "qnap", label: "QNAP QTS" },
  { id: "proxmox", label: "Proxmox VE" },
  { id: "truenas", label: "TrueNAS" },
  { id: "ubuntu", label: siUbuntu.title },
  { id: "debian", label: siDebian.title },
  { id: "alpine", label: siAlpinelinux.title },
  { id: "arch", label: siArchlinux.title },
  { id: "manjaro", label: siManjaro.title },
  { id: "endeavour", label: siEndeavouros.title },
  { id: "fedora", label: siFedora.title },
  { id: "centos", label: siCentos.title },
  { id: "rhel", label: "Red Hat (RHEL)" },
  { id: "rocky", label: siRockylinux.title },
  { id: "almalinux", label: siAlmalinux.title },
  { id: "opensuse", label: siOpensuse.title },
  { id: "kali", label: siKalilinux.title },
  { id: "mint", label: siLinuxmint.title },
  { id: "popos", label: siPopos.title },
  { id: "elementary", label: siElementary.title },
  { id: "nixos", label: siNixos.title },
  { id: "gentoo", label: siGentoo.title },
  { id: "void", label: siVoidlinux.title },
  { id: "slackware", label: siSlackware.title },
  { id: "raspbian", label: siRaspberrypi.title },
  { id: "amazon", label: "Amazon Linux" },
  { id: "generic", label: "Generic Linux" },
];

// ══════════════════════════════════════════════════════════════════════════════
// Distro resolution (stored os_icon -> label/tag heuristic -> generic Linux)
// ══════════════════════════════════════════════════════════════════════════════

function heuristicDistro(host: Host): DistroType {
  const combined = [
    host.label ?? "",
    (host.tags ?? []).join(" "),
    host.username ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (/\b(windows|win10|win11|winserver)\b/.test(combined)) return "windows";
  if (combined.includes("routeros" ) || combined.includes("mikrotik")) return "routeros";
  if (combined.includes("keenetic")) return "keenetic";
  if (combined.includes("cisco")) return "cisco";
  if (combined.includes("edgeos")) return "edgeos";
  if (combined.includes("unifi")) return "unifi";
  if (combined.includes("pfsense")) return "pfsense";
  if (combined.includes("opnsense")) return "opnsense";
  if (combined.includes("synology")) return "synology";
  if (combined.includes("qnap")) return "qnap";
  if (combined.includes("proxmox")) return "proxmox";
  if (combined.includes("truenas")) return "truenas";
  if (combined.includes("ubuntu")) return "ubuntu";
  if (combined.includes("kali")) return "kali";
  if (combined.includes("mint")) return "mint";
  if (combined.includes("pop_os") || combined.includes("popos")) return "popos";
  if (combined.includes("elementary")) return "elementary";
  if (combined.includes("debian") || combined.includes("deb")) return "debian";
  if (combined.includes("alpine")) return "alpine";
  if (combined.includes("manjaro")) return "manjaro";
  if (combined.includes("endeavour")) return "endeavour";
  if (combined.includes("arch")) return "arch";
  if (combined.includes("fedora")) return "fedora";
  if (combined.includes("rocky")) return "rocky";
  if (combined.includes("alma")) return "almalinux";
  if (combined.includes("centos")) return "centos";
  if (combined.includes("rhel") || combined.includes("redhat") || combined.includes("red hat")) return "rhel";
  if (combined.includes("opensuse") || combined.includes("suse")) return "opensuse";
  if (combined.includes("nixos")) return "nixos";
  if (combined.includes("gentoo")) return "gentoo";
  if (combined.includes("void")) return "void";
  if (combined.includes("slackware")) return "slackware";
  if (combined.includes("pi") || combined.includes("raspberry") || combined.includes("raspbian")) return "raspbian";
  if (combined.includes("amazon") || combined.includes("amzn")) return "amazon";
  return "generic";
}

export function detectDistro(host: Host): DistroMeta {
  if (host.os_icon) {
    const slug = host.os_icon.replace(/^manual:/, "") as DistroType;
    const meta = DISTRO_MAP[slug];
    if (meta) return meta;
  }
  const type = heuristicDistro(host);
  return DISTRO_MAP[type];
}

// ══════════════════════════════════════════════════════════════════════════════
// DistroBadge Component
// ══════════════════════════════════════════════════════════════════════════════

export function DistroBadge({ host, size = "md" }: { host: Host; size?: "sm" | "md" | "lg" }) {
  const distro = detectDistro(host);
  const dim = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-11 w-11";
  const iconSize = size === "lg" ? 24 : size === "sm" ? 16 : 20;

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-xl text-white shadow-md transition-transform duration-200 group-hover:scale-105 ${dim}`}
      style={{ backgroundColor: distro.bgColor }}
      title={distro.label}
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        className="shrink-0 fill-current"
      >
        <path d={distro.icon.path} />
      </svg>
    </div>
  );
}
