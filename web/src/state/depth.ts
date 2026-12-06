import { createDepthPreference } from '../lib/depth';
import { setState } from './store';

export const depthPreference = createDepthPreference({
    read: key => localStorage.getItem(key),
    write: (key, value) => localStorage.setItem(key, value),
    onChange: value => setState({ depth: value })
});
depthPreference.identity(null);
