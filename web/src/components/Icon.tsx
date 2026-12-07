import {
    Archive, ArrowUp, Bell, Briefcase, Camera, Check, ChevronDown, ChevronLeft, CircleHelp, Columns2, Copy, Database, Download, Ellipsis,
    ExternalLink, FileText, Globe, Heart, KeyRound, Laptop, Layers, Library, Lock, LogIn, LogOut, MessageSquare, Moon, PanelLeft, Paperclip,
    Plus, Printer, RefreshCw, Search, Settings, Shield, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Square, SquarePen, Sun, Trash2,
    User, UserPlus, Users, X, Zap, type LucideIcon
} from 'lucide-react';

/** Every glyph the app uses, by its stable name. Lucide icons share one stroke weight and grid. */
export const icons = {
    archive: Archive, 'arrow-up': ArrowUp, bell: Bell, bolt: Zap, briefcase: Briefcase, camera: Camera, chat: MessageSquare, check: Check,
    chevron: ChevronDown, 'chevron-left': ChevronLeft, columns: Columns2, compose: SquarePen, copy: Copy, download: Download, external: ExternalLink,
    family: Users, file: FileText, globe: Globe, heart: Heart, help: CircleHelp, key: KeyRound, layers: Layers, library: Library, lock: Lock,
    login: LogIn, logout: LogOut, moon: Moon, more: Ellipsis, panel: PanelLeft, paperclip: Paperclip, plus: Plus, printer: Printer,
    refresh: RefreshCw, search: Search, settings: Settings, shield: Shield, 'shield-check': ShieldCheck, shopping: ShoppingBag,
    sliders: SlidersHorizontal, sparkles: Sparkles, stop: Square, storage: Database, sun: Sun, devices: Laptop, trash: Trash2, user: User,
    'user-plus': UserPlus, x: X
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof icons | 'echo';

/** The Atlas brand mark, referenced from the shared SVG sprite. */
export function Mark({ className = 'glyph' }: { className?: string }) {
    return <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false"><use href="/atlas-mark.svg?v=echo-4#echosphere" /></svg>;
}

export function Icon({ name, className = 'glyph', size }: { name: IconName; className?: string; size?: number }) {
    if (name === 'echo') return <Mark className={className} />;
    const Glyph = icons[name] || MessageSquare;
    return <Glyph className={className} size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
