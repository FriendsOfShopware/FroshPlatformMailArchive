import { describe, expect, it } from 'vitest';
import { archiveColumns, METADATA_PROPERTIES } from './archive-columns.mjs';

describe('archiveColumns', () => {
    it('lists the columns of the main list in order', () => {
        expect(archiveColumns().map((column) => column.property)).toEqual([
            'createdAt',
            'transportState',
            'subject',
            'receiver',
            'sender',
            'cc',
            'bcc',
            'customer',
            'salesChannel',
            'order',
            'flow',
            'mailTemplate',
            'attachments',
            'sendHistory',
            'trigger',
        ]);
    });

    it('labels the date column as sent date and every other one by its property', () => {
        const labels = Object.fromEntries(
            archiveColumns().map((column) => [column.property, column.label])
        );

        expect(labels.createdAt).toBe(
            'frosh-mail-archive.list.columns.sentDate'
        );
        expect(labels.trigger).toBe('frosh-mail-archive.list.columns.trigger');
        expect(
            archiveColumns().every(
                (column) => column.dataIndex === column.property
            )
        ).toBe(true);
    });

    it('leaves out excluded properties', () => {
        const properties = archiveColumns({ exclude: ['customer'] }).map(
            (column) => column.property
        );

        expect(properties).not.toContain('customer');
        expect(properties).toHaveLength(14);
    });

    it('only switches sorting off when asked to', () => {
        expect(
            archiveColumns().find((c) => c.property === 'subject').sortable
        ).toBeUndefined();
        expect(
            archiveColumns({ sortable: false }).every(
                (column) => column.sortable === false
            )
        ).toBe(true);
    });

    it('has a cell for every column that is not rendered by the listing itself', () => {
        const rest = archiveColumns()
            .map((column) => column.property)
            .filter(
                (property) =>
                    !['createdAt', 'transportState', 'subject'].includes(
                        property
                    )
            );

        expect(METADATA_PROPERTIES.slice().sort()).toEqual(rest.sort());
    });
});
