/**
 * The app's icon set, imported one file at a time.
 *
 * Importing from the `lucide-react-native` barrel is what you would write, and
 * it costs 2.5MB. Metro does not tree-shake, so `import { Camera } from
 * "lucide-react-native"` pulls the module that re-exports all ~1600 icons, and
 * every one of them lands in the Hermes bundle. Measured on the Android export:
 * 3.7MB before, 6.2MB after, and a grep of the bundle finds `AlarmClockCheck`
 * and `CloudDrizzle` in an app that uses neither. On a phone, that is download
 * size, install size and cold-start parse time bought for nothing.
 *
 * Deep-importing each icon fixes it, but doing that at every call site is 29
 * unreadable paths sprinkled through the screens, and a path with a typo in it
 * fails at bundle time rather than in the editor. So it happens once, here, and
 * screens import from `@/ui/icons` exactly as they used to import from the
 * package.
 *
 * The per-icon files ship no types of their own, which is what
 * `src/types/lucide-icons.d.ts` is for.
 *
 * **Adding an icon:** find its kebab-case file name (`ClipboardCheck` is
 * `clipboard-check`), add a line below, and keep the list alphabetical. Do not
 * import from `lucide-react-native` directly in a screen: `tests/bundle-size`
 * has nothing to say about it, but the next Android export will be 2.5MB
 * heavier and nobody will know which commit did it.
 */

export { default as AtSign } from "lucide-react-native/dist/esm/icons/at-sign";
export { default as Activity } from "lucide-react-native/dist/esm/icons/activity";
export { default as Archive } from "lucide-react-native/dist/esm/icons/archive";
export { default as Ban } from "lucide-react-native/dist/esm/icons/ban";
export { default as Bell } from "lucide-react-native/dist/esm/icons/bell";
export { default as Bookmark } from "lucide-react-native/dist/esm/icons/bookmark";
export { default as BellRing } from "lucide-react-native/dist/esm/icons/bell-ring";
export { default as Building2 } from "lucide-react-native/dist/esm/icons/building-2";
export { default as Calendar } from "lucide-react-native/dist/esm/icons/calendar";
export { default as CalendarClock } from "lucide-react-native/dist/esm/icons/calendar-clock";
export { default as Camera } from "lucide-react-native/dist/esm/icons/camera";
export { default as ChartColumn } from "lucide-react-native/dist/esm/icons/chart-column";
export { default as CheckCheck } from "lucide-react-native/dist/esm/icons/check-check";
export { default as Library } from "lucide-react-native/dist/esm/icons/library";
export { default as Link2 } from "lucide-react-native/dist/esm/icons/link-2";
export { default as Lock } from "lucide-react-native/dist/esm/icons/lock";
export { default as LockOpen } from "lucide-react-native/dist/esm/icons/lock-open";
export { default as NotebookPen } from "lucide-react-native/dist/esm/icons/notebook-pen";
export { default as Clock } from "lucide-react-native/dist/esm/icons/clock";
export { default as Copy } from "lucide-react-native/dist/esm/icons/copy";
export { default as Code } from "lucide-react-native/dist/esm/icons/code";
export { default as ChevronDown } from "lucide-react-native/dist/esm/icons/chevron-down";
export { default as ChevronLeft } from "lucide-react-native/dist/esm/icons/chevron-left";
export { default as ChevronRight } from "lucide-react-native/dist/esm/icons/chevron-right";
export { default as ChevronUp } from "lucide-react-native/dist/esm/icons/chevron-up";
export { default as CircleCheck } from "lucide-react-native/dist/esm/icons/circle-check";
export { default as CircleQuestionMark } from "lucide-react-native/dist/esm/icons/circle-question-mark";
export { default as ClipboardCheck } from "lucide-react-native/dist/esm/icons/clipboard-check";
export { default as CloudUpload } from "lucide-react-native/dist/esm/icons/cloud-upload";
export { default as CreditCard } from "lucide-react-native/dist/esm/icons/credit-card";
export { default as Expand } from "lucide-react-native/dist/esm/icons/expand";
export { default as ExternalLink } from "lucide-react-native/dist/esm/icons/external-link";
export { default as FileText } from "lucide-react-native/dist/esm/icons/file-text";
export { default as Flag } from "lucide-react-native/dist/esm/icons/flag";
export { default as FolderInput } from "lucide-react-native/dist/esm/icons/folder-input";
export { default as FolderKanban } from "lucide-react-native/dist/esm/icons/folder-kanban";
export { default as FolderPlus } from "lucide-react-native/dist/esm/icons/folder-plus";
export { default as FolderSearch } from "lucide-react-native/dist/esm/icons/folder-search";
export { default as FilePlus } from "lucide-react-native/dist/esm/icons/file-plus";
export { default as FileArchive } from "lucide-react-native/dist/esm/icons/file-archive";
export { default as Folders } from "lucide-react-native/dist/esm/icons/folders";
export { default as GitMerge } from "lucide-react-native/dist/esm/icons/git-merge";
export { default as History } from "lucide-react-native/dist/esm/icons/history";
export { default as Navigation } from "lucide-react-native/dist/esm/icons/navigation";
export { default as House } from "lucide-react-native/dist/esm/icons/house";
export { default as ImageDown } from "lucide-react-native/dist/esm/icons/image-down";
export { default as ImageOff } from "lucide-react-native/dist/esm/icons/image-off";
export { default as Images } from "lucide-react-native/dist/esm/icons/images";
export { default as Inbox } from "lucide-react-native/dist/esm/icons/inbox";
export { default as Kanban } from "lucide-react-native/dist/esm/icons/kanban";
export { default as LayoutTemplate } from "lucide-react-native/dist/esm/icons/layout-template";
export { default as Layers } from "lucide-react-native/dist/esm/icons/layers";
export { default as LayoutDashboard } from "lucide-react-native/dist/esm/icons/layout-dashboard";
export { default as LayoutGrid } from "lucide-react-native/dist/esm/icons/layout-grid";
export { default as LifeBuoy } from "lucide-react-native/dist/esm/icons/life-buoy";
export { default as ListTodo } from "lucide-react-native/dist/esm/icons/list-todo";
export { default as LocateFixed } from "lucide-react-native/dist/esm/icons/locate-fixed";
export { default as LogOut } from "lucide-react-native/dist/esm/icons/log-out";
export { default as MapPin } from "lucide-react-native/dist/esm/icons/map-pin";
export { default as Megaphone } from "lucide-react-native/dist/esm/icons/megaphone";
export { default as Menu } from "lucide-react-native/dist/esm/icons/menu";
export { default as MessageSquare } from "lucide-react-native/dist/esm/icons/message-square";
export { default as Mic } from "lucide-react-native/dist/esm/icons/mic";
export { default as Paperclip } from "lucide-react-native/dist/esm/icons/paperclip";
export { default as PanelRightClose } from "lucide-react-native/dist/esm/icons/panel-right-close";
export { default as PanelRightOpen } from "lucide-react-native/dist/esm/icons/panel-right-open";
export { default as PenLine } from "lucide-react-native/dist/esm/icons/pen-line";
export { default as Play } from "lucide-react-native/dist/esm/icons/play";
export { default as Plus } from "lucide-react-native/dist/esm/icons/plus";
export { default as Quote } from "lucide-react-native/dist/esm/icons/quote";
export { default as RefreshCw } from "lucide-react-native/dist/esm/icons/refresh-cw";
export { default as RotateCcw } from "lucide-react-native/dist/esm/icons/rotate-ccw";
export { default as Save } from "lucide-react-native/dist/esm/icons/save";
export { default as Search } from "lucide-react-native/dist/esm/icons/search";
export { default as Send } from "lucide-react-native/dist/esm/icons/send";
export { default as Server } from "lucide-react-native/dist/esm/icons/server";
export { default as Share2 } from "lucide-react-native/dist/esm/icons/share-2";
export { default as ShieldCheck } from "lucide-react-native/dist/esm/icons/shield-check";
export { default as Sparkles } from "lucide-react-native/dist/esm/icons/sparkles";
export { default as Square } from "lucide-react-native/dist/esm/icons/square";
export { default as SquareCheckBig } from "lucide-react-native/dist/esm/icons/square-check-big";
export { default as Star } from "lucide-react-native/dist/esm/icons/star";
export { default as Tag } from "lucide-react-native/dist/esm/icons/tag";
export { default as TextSelect } from "lucide-react-native/dist/esm/icons/text-select";
export { default as Trash2 } from "lucide-react-native/dist/esm/icons/trash-2";
export { default as Printer } from "lucide-react-native/dist/esm/icons/printer";
export { default as ListPlus } from "lucide-react-native/dist/esm/icons/list-plus";
export { default as ClipboardPaste } from "lucide-react-native/dist/esm/icons/clipboard-paste";
export { default as TriangleAlert } from "lucide-react-native/dist/esm/icons/triangle-alert";
export { default as User } from "lucide-react-native/dist/esm/icons/user";
export { default as UserPlus } from "lucide-react-native/dist/esm/icons/user-plus";
export { default as Check } from "lucide-react-native/dist/esm/icons/check";
export { default as HardHat } from "lucide-react-native/dist/esm/icons/hard-hat";
export { default as Users } from "lucide-react-native/dist/esm/icons/users";
export { default as UserX } from "lucide-react-native/dist/esm/icons/user-x";
export { default as Video } from "lucide-react-native/dist/esm/icons/video";
export { default as VideoOff } from "lucide-react-native/dist/esm/icons/video-off";
export { default as WifiOff } from "lucide-react-native/dist/esm/icons/wifi-off";
export { default as Workflow } from "lucide-react-native/dist/esm/icons/workflow";
export { default as X } from "lucide-react-native/dist/esm/icons/x";
export { default as KeyRound } from "lucide-react-native/dist/esm/icons/key-round";
export { default as Mail } from "lucide-react-native/dist/esm/icons/mail";
export { default as Palette } from "lucide-react-native/dist/esm/icons/palette";
export { default as SlidersHorizontal } from "lucide-react-native/dist/esm/icons/sliders-horizontal";
export { default as UserRound } from "lucide-react-native/dist/esm/icons/user-round";
export { default as Moon } from "lucide-react-native/dist/esm/icons/moon";
export { default as Shrink } from "lucide-react-native/dist/esm/icons/shrink";
export { default as Smartphone } from "lucide-react-native/dist/esm/icons/smartphone";
export { default as Sun } from "lucide-react-native/dist/esm/icons/sun";
export { default as Circle } from "lucide-react-native/dist/esm/icons/circle";
export { default as CircleSlash } from "lucide-react-native/dist/esm/icons/circle-slash";
export { default as CircleDashed } from "lucide-react-native/dist/esm/icons/circle-dashed";
export { default as Gauge } from "lucide-react-native/dist/esm/icons/gauge";
export { default as Globe } from "lucide-react-native/dist/esm/icons/globe";
export { default as Maximize } from "lucide-react-native/dist/esm/icons/maximize";
export { default as Minimize } from "lucide-react-native/dist/esm/icons/minimize";
export { default as StickyNote } from "lucide-react-native/dist/esm/icons/sticky-note";
export { default as ZoomIn } from "lucide-react-native/dist/esm/icons/zoom-in";
export { default as ZoomOut } from "lucide-react-native/dist/esm/icons/zoom-out";
export { default as QrCode } from "lucide-react-native/dist/esm/icons/qr-code";
export { default as Download } from "lucide-react-native/dist/esm/icons/download";
export { default as EllipsisVertical } from "lucide-react-native/dist/esm/icons/ellipsis-vertical";
export { default as Eye } from "lucide-react-native/dist/esm/icons/eye";
export { default as EyeOff } from "lucide-react-native/dist/esm/icons/eye-off";
export { default as ArrowLeftRight } from "lucide-react-native/dist/esm/icons/arrow-left-right";
export { default as Crop } from "lucide-react-native/dist/esm/icons/crop";
export { default as Footprints } from "lucide-react-native/dist/esm/icons/footprints";
export { default as Grid3x3 } from "lucide-react-native/dist/esm/icons/grid-3x3";
export { default as ImageIcon } from "lucide-react-native/dist/esm/icons/image";
export { default as Pencil } from "lucide-react-native/dist/esm/icons/pencil";
export { default as Ruler } from "lucide-react-native/dist/esm/icons/ruler";
export { default as ScanLine } from "lucide-react-native/dist/esm/icons/scan-line";
export { default as ScrollText } from "lucide-react-native/dist/esm/icons/scroll-text";
export { default as SwitchCamera } from "lucide-react-native/dist/esm/icons/switch-camera";
// Formatted text toolbar and company settings.
export { default as Bold } from "lucide-react-native/dist/esm/icons/bold";
export { default as Italic } from "lucide-react-native/dist/esm/icons/italic";
export { default as Heading1 } from "lucide-react-native/dist/esm/icons/heading-1";
export { default as Heading2 } from "lucide-react-native/dist/esm/icons/heading-2";
export { default as Heading3 } from "lucide-react-native/dist/esm/icons/heading-3";
export { default as List } from "lucide-react-native/dist/esm/icons/list";
export { default as ListOrdered } from "lucide-react-native/dist/esm/icons/list-ordered";
export { default as Pilcrow } from "lucide-react-native/dist/esm/icons/pilcrow";
export { default as Link } from "lucide-react-native/dist/esm/icons/link";
export { default as Unlink } from "lucide-react-native/dist/esm/icons/unlink";
export { default as SeparatorHorizontal } from "lucide-react-native/dist/esm/icons/separator-horizontal";
export { default as ImagePlus } from "lucide-react-native/dist/esm/icons/image-plus";
export { default as Phone } from "lucide-react-native/dist/esm/icons/phone";
export { default as ArrowRight } from "lucide-react-native/dist/esm/icons/arrow-right";
export { default as BookOpen } from "lucide-react-native/dist/esm/icons/book-open";
export { default as FolderOpen } from "lucide-react-native/dist/esm/icons/folder-open";
export { default as LogIn } from "lucide-react-native/dist/esm/icons/log-in";
export { default as MailCheck } from "lucide-react-native/dist/esm/icons/mail-check";
export { default as Newspaper } from "lucide-react-native/dist/esm/icons/newspaper";
export { default as PartyPopper } from "lucide-react-native/dist/esm/icons/party-popper";
export { default as Settings } from "lucide-react-native/dist/esm/icons/settings";
export { default as Signature } from "lucide-react-native/dist/esm/icons/signature";
export { default as Type } from "lucide-react-native/dist/esm/icons/type";
export { default as Upload } from "lucide-react-native/dist/esm/icons/upload";
export { default as ArrowUp } from "lucide-react-native/dist/esm/icons/arrow-up";
