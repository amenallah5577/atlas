import { iconPaths } from './icon-paths';

export type IconName = keyof typeof iconPaths | string;

/** Renders one of the constant glyphs. The markup comes only from the fixed iconPaths table. */
export function Icon({ name, className = 'glyph' }: { name: IconName; className?: string }) {
    return (
        <svg className={className} viewBox={name === 'echo' ? '0 0 32 32' : '0 0 24 24'} fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
            dangerouslySetInnerHTML={{ __html: iconPaths[name] || iconPaths.chat }} />
    );
}
