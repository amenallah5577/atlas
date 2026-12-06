export const controls: Record<'jobs' | 'marketplace', string[]> = {
    jobs: ['role', 'location', 'work style', 'experience', 'employment type'],
    marketplace: ['product', 'delivery country', 'budget', 'currency', 'requirements']
};
export const columns: Record<'jobs' | 'marketplace', string[]> = {
    jobs: ['title', 'employer', 'location', 'remote eligibility', 'employment type', 'salary and period', 'posted date', 'requirements'],
    marketplace: ['product and variant', 'seller', 'price and currency', 'availability', 'delivery region', 'shipping and taxes', 'specifications']
};
export const kindName: Record<string, string> = { jobs: 'Jobs', marketplace: 'Marketplace', research: 'Web research', pdf: 'Document analysis' };
export const typeName: Record<string, string> = { pdf: 'PDF', docx: 'Word', txt: 'Text', md: 'Markdown', csv: 'CSV' };
export const DOCUMENT_FILE = /\.(?:pdf|docx|txt|md|markdown|csv)$/i;
export const MAX_UPLOAD = 5 * 1024 * 1024;
export const placeholders: Record<string, string> = { role: 'Frontend developer', location: 'Country or city', product: 'Model or category',
    'delivery country': 'Country', budget: 'Maximum amount', currency: 'e.g. TND, EUR, USD', experience: 'Any level' };

export function dateLabel(value?: string) {
    const date = new Date(value || '');
    return value && Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}
export const passageLabel = (passage: { label?: string; page?: number }) => passage.label || (passage.page ? 'Page ' + passage.page : '');
