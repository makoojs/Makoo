import { coreErrors } from '../error/coreErrors';

export function checkSelector(field: string, selector: string): void {
	try {
		document.createDocumentFragment().querySelector(selector);
	} catch {
		throw coreErrors.createThrowable('MAKOO_DECLARATION_INVALID', {
			details: {
				reason: `${field}: Expected a valid CSS selector, got "${selector}"`
			}
		});
	}
}
