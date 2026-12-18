/**
 * Formats a byte count as "84.0 KiB".
 */
export function formatSize(bytes) {
    const thresh = 1024;
    const dp = 1;
    let formatted = bytes;

    if (Math.abs(bytes) < thresh) {
        return bytes + ' B';
    }

    const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
    let index = -1;
    const reach = 10 ** dp;

    do {
        formatted /= thresh;
        ++index;
    } while (
        Math.round(Math.abs(formatted) * reach) / reach >= thresh &&
        index < units.length - 1
    );

    return formatted.toFixed(dp) + ' ' + units[index];
}
