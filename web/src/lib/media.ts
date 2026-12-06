import { useSyncExternalStore } from 'react';

export const MOBILE_QUERY = '(max-width: 800px)';
const media = () => matchMedia(MOBILE_QUERY);
// Some browsers and device emulators skip the media query change event, so a resize also re-reads the query.
function subscribe(listener: () => void) {
    const query = media();
    query.addEventListener('change', listener);
    window.addEventListener('resize', listener);
    return () => { query.removeEventListener('change', listener); window.removeEventListener('resize', listener); };
}
export function useMobile() {
    return useSyncExternalStore(subscribe, () => media().matches, () => false);
}
