'use strict';

// Deliberately small arithmetic grammar: no identifiers, properties, calls or eval.
function calculate(expression) {
    if (typeof expression !== 'string' || expression.length > 240 || !/^[\d\s.+\-*/()%]+$/.test(expression)) throw new Error('Use numbers and arithmetic operators only.');
    const tokens = expression.match(/\d+(?:\.\d+)?|\.\d+|[()+\-*/%]/g) || [];
    if (!tokens.length || tokens.length > 100) throw new Error('Calculation is too large.');
    if (tokens.join('') !== expression.replace(/\s/g, '')) throw new Error('Invalid numeric syntax.');
    let index = 0, nesting = 0;
    function primary() {
        if (++nesting > 20) throw new Error('Calculation is too deeply nested.');
        let value;
        if (tokens[index] === '+' || tokens[index] === '-') { const sign = tokens[index++]; value = primary() * (sign === '-' ? -1 : 1); }
        else if (tokens[index] === '(') { index++; value = sum(); if (tokens[index++] !== ')') throw new Error('Unclosed parentheses.'); }
        else { value = Number(tokens[index++]); if (!Number.isFinite(value)) throw new Error('A number is required.'); }
        if (tokens[index] === '%') { value /= 100; index++; }
        nesting--; return value;
    }
    function product() { let value = primary(); while (['*', '/'].includes(tokens[index])) { const op = tokens[index++], rhs = primary(); if (op === '/' && rhs === 0) throw new Error('Division by zero is undefined.'); value = op === '*' ? value * rhs : value / rhs; } return value; }
    function sum() { let value = product(); while (['+', '-'].includes(tokens[index])) { const op = tokens[index++], rhs = product(); value = op === '+' ? value + rhs : value - rhs; } return value; }
    const value = sum();
    if (index !== tokens.length || !Number.isFinite(value) || Math.abs(value) > 1e15) throw new Error('Invalid or out-of-range calculation.');
    return Number(value.toPrecision(12));
}
const units = {
    mm: ['length', .001], cm: ['length', .01], m: ['length', 1], km: ['length', 1000], inch: ['length', .0254], inches: ['length', .0254], ft: ['length', .3048], feet: ['length', .3048], mile: ['length', 1609.344], miles: ['length', 1609.344],
    g: ['mass', 1], kg: ['mass', 1000], lb: ['mass', 453.59237], lbs: ['mass', 453.59237], oz: ['mass', 28.349523125],
    ml: ['volume', .001], l: ['volume', 1], liters: ['volume', 1], litres: ['volume', 1],
    seconds: ['time', 1], minutes: ['time', 60], hours: ['time', 3600], days: ['time', 86400]
};
function convert(value, from, to) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error('Invalid quantity.');
    from = from.toLowerCase(); to = to.toLowerCase();
    if (['c', 'f', 'k'].includes(from) && ['c', 'f', 'k'].includes(to)) {
        const celsius = from === 'c' ? value : from === 'f' ? (value - 32) * 5 / 9 : value - 273.15;
        if (celsius < -273.15) throw new Error('Temperature is below absolute zero.');
        return Number((to === 'c' ? celsius : to === 'f' ? celsius * 9 / 5 + 32 : celsius + 273.15).toPrecision(12));
    }
    if (!units[from] || !units[to] || units[from][0] !== units[to][0]) throw new Error('Choose compatible supported units.');
    return Number((value * units[from][1] / units[to][1]).toPrecision(12));
}
function simpleCalculation(text) {
    const value = String(text).trim().replace(/[?=.]$/, '').replace(/^(?:please\s+)?(?:calculate|compute|what is|what's|evaluate)\s+/i, '');
    let match = /^(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*(\w+)\s+(?:to|in)\s+(\w+)$/i.exec(value);
    if (match) { try { return { text: `${match[1]} ${match[2]} = ${convert(Number(match[1]), match[2], match[3])} ${match[3]}.`, operation: 'conversion', inputs: [match[1], match[2], match[3]] }; } catch { return null; } }
    match = /^(\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)$/i.exec(value);
    const expression = match ? `${match[1]}/100*${match[2]}` : value.replace(/[×x]/g, '*').replace(/÷/g, '/');
    if (!/^[\d\s.+\-*/()%]+$/.test(expression) || !/[+\-*/%]/.test(expression)) return null;
    try { return { text: `${value} = ${calculate(expression)}.`, operation: 'arithmetic', expression, inputs: match ? [match[1], match[2]] : expression.match(/\d+(?:\.\d+)?/g) }; } catch { return null; }
}
function offerTotals(listings) {
    const amount = text => {
        const match = /^(?:(USD|EUR|GBP|TND|CAD|AUD)\s*|([$€£])\s*)(\d+(?:\.\d{1,2})?)$/i.exec(text.trim());
        return match ? { currency: (match[1] || ({ $: 'USD', '€': 'EUR', '£': 'GBP' })[match[2]]).toUpperCase(), amount: Number(match[3]) } : null;
    };
    return listings.flatMap(listing => {
        const price = listing.fields['price and currency'], fees = listing.fields['shipping and taxes'];
        if (!price || !fees || price.source !== fees.source) return [];
        const parsed = amount(price.text);
        if (!parsed || !/\b(?:tax(?:es)? included|includes? (?:all )?tax(?:es)?|VAT included)\b/i.test(fees.text)) return [];
        let shipping = 0;
        if (!/\b(?:free shipping|free delivery|shipping (?:is )?free|delivery (?:is )?free)\b/i.test(fees.text)) {
            const shippingMatch = /\b(?:shipping|delivery)\s*(?:costs?|fee|is|:)??\s*((?:USD|EUR|GBP|TND|CAD|AUD|[$€£])\s*\d+(?:\.\d{1,2})?)/i.exec(fees.text);
            const shippingAmount = shippingMatch && amount(shippingMatch[1]);
            if (!shippingAmount || shippingAmount.currency !== parsed.currency) return [];
            shipping = shippingAmount.amount;
        }
        const total = calculate(`${parsed.amount}+${shipping}`);
        return [{ text: `Delivered total: ${parsed.currency} ${total.toFixed(2)} (price ${parsed.amount.toFixed(2)} + shipping ${shipping.toFixed(2)}; taxes included).`,
            operation: 'delivered_total', value: total, currency: parsed.currency,
            inputs: [price, fees], source: listing.source }];
    });
}
module.exports = { calculate, convert, simpleCalculation, offerTotals };
