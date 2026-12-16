// Shared content for the RobinLab home page. Mirrors scripts/root/index.html
// and the URLs in scripts/root/js/links.js. Edit here, not in components.

export interface NavItem {
  label: string;
  href: string;
}

export const NAV: NavItem[] = [
  { label: 'Projects', href: '/projects' },
  { label: 'Collection', href: '/collection' },
  { label: 'Logos', href: '/logos' },
  { label: 'Certificates', href: '/certificates' },
  { label: 'Decks', href: '/presentations' },
  { label: 'Music', href: '/music' },
  { label: '3D', href: '/3d' },
  { label: 'AI', href: '/skills' },
  { label: 'About', href: '/#about' },
  { label: 'Contact', href: '/#contact' },
];

export interface ProjectInfo {
  name: string;
  color: string;
  /** Watermark + logo image, relative to the site root. */
  image: string;
  description: string;
  /** Project page, relative to the site root (projects/<Name>/index.html). */
  href: string;
  /** Anchor id used in the original markup for data-link lookups. */
  linkLabel: string;
}

export const PROJECTS: ProjectInfo[] = [
  {
    name: 'PyWix',
    color: '#6ea8ff',
    image: 'assets/app-icon/pywix-icon-192.webp',
    description:
      'A PySide6 desktop tool that wraps PyInstaller in a guided interface, turning Python scripts into Windows apps without hand-written build commands.',
    href: 'projects/Pywix/index.html',
    linkLabel: 'Open PyWix',
  },
  {
    name: 'CodeLens',
    color: '#4fe3c1',
    image: 'assets/app-icon/codelens-icon.ico',
    description:
      'A precision line and symbol search tool for any text file, with a terminal app and a desktop app sharing one search engine.',
    href: 'projects/CodeLens/index.html',
    linkLabel: 'Open CodeLens',
  },
  {
    name: 'Contact Book',
    color: '#ffb454',
    image: 'assets/app-icon/contactbook-icon.png',
    description:
      'A private desktop address book built with Python and PySide6: multiple contact books, VCF import and calling through Phone Link.',
    href: 'projects/Contact%20Book/index.html',
    linkLabel: 'Open Contact Book',
  },
  {
    name: 'Motiva',
    color: '#b48cff',
    image: 'projects/Motiva/Assets/logo/favicon.svg',
    description:
      'A native Windows app that plays videos and GIFs as a live desktop wallpaper, behind your desktop icons.',
    href: 'projects/Motiva/index.html',
    linkLabel: 'Open Motiva',
  },
  {
    name: 'Dockly',
    color: '#38bdf8',
    image: 'projects/Dockly/assets/img/dockly-mark.svg',
    description:
      'A Windows desktop launcher and workspace hub. Organize apps, files, links, collections and connectors in one fast, visually rich interface.',
    href: 'projects/Dockly/index.html',
    linkLabel: 'Open Dockly',
  },
];

export interface ContactItem {
  label: string;
  href: string;
  title: string;
  /** Brand image, or a CSS icon class name (e.g. 'ic-github'). */
  img?: string;
  icon?: string;
  external: boolean;
}

export const CONTACT: ContactItem[] = [
  { label: 'Outlook', href: 'mailto:hema82471@outlook.com', title: 'hema82471@outlook.com', img: 'assets/icons/brands/outlook.svg', external: false },
  { label: 'Gmail', href: 'mailto:guptaji0358@gmail.com', title: 'guptaji0358@gmail.com', img: 'assets/icons/brands/gmail.svg', external: false },
  { label: 'GitHub', href: 'https://github.com/guptaji0358', title: 'github.com/guptaji0358', icon: 'ic-github', external: true },
  { label: 'X', href: 'https://x.com/RobinGupta0358', title: 'x.com/RobinGupta0358', img: 'assets/icons/brands/x-brand.svg', external: true },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/robin-gupta-25849b36a/', title: 'linkedin.com/in/robin-gupta', img: 'assets/icons/brands/linkedin-brand.svg', external: true },
];

export const CURRENT_YEAR = new Date().getFullYear();
