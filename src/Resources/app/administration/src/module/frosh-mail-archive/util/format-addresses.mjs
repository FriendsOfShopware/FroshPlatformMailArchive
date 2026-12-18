/**
 * Formats a map of email => name as "Name <email>, other@example.com".
 * A name that is the address itself is not repeated.
 * Returns an empty string when the map is empty or unknown (null/undefined).
 */
export function formatAddresses(addresses) {
    return Object.entries(addresses ?? {})
        .map(([email, name]) =>
            name && name !== email ? `${name} <${email}>` : email
        )
        .join(', ');
}
