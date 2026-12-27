import { hasPermission } from './catalog';

export interface MenuEntry {
    key: string;
    label: string;
    route: string;
    parent_key?: string | null;
    required_permission?: string | null;
    selected?: boolean;
    has_children?: boolean;
}

export function hasMenuPermission(permissions: readonly string[], key: string, required?: string | null): boolean {
    return (
        !required ||
        hasPermission(permissions, required) ||
        (key === 'user.manage' && permissions.includes('user.import')) ||
        (key === 'scrap.module' &&
            permissions.some((p) =>
                ['scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export', 'scrap.manage'].includes(p)
            )) ||
        (key === 'qgate_chain.module' &&
            permissions.some((p) =>
                [
                    'qgate_chain.view',
                    'qgate_chain.create',
                    'qgate_chain.edit',
                    'qgate_chain.delete',
                    'qgate_chain.export',
                    'master.manage',
                ].includes(p)
            ))
    );
}

/** A selected leaf brings its accessible ancestors; empty containers never become links. */
export function visibleMenus(catalog: MenuEntry[], permissions: readonly string[]): MenuEntry[] {
    const byKey = new Map(catalog.map(menu => [menu.key, menu]));
    const parents = new Set(catalog.flatMap(menu => menu.parent_key ? [menu.parent_key] : []));
    const visible = new Set<string>();
    for (const leaf of catalog) {
        if (leaf.selected === false || leaf.has_children || parents.has(leaf.key)) continue;
        const chain: MenuEntry[] = [];
        const seen = new Set<string>();
        let current: MenuEntry | undefined = leaf;
        let valid = true;
        while (current) {
            if (seen.has(current.key) || !hasMenuPermission(permissions, current.key, current.required_permission)) {
                valid = false;
                break;
            }
            seen.add(current.key);
            chain.push(current);
            if (!current.parent_key) break;
            current = byKey.get(current.parent_key);
            if (!current) valid = false;
        }
        if (valid) for (const menu of chain) visible.add(menu.key);
    }
    return catalog.filter(menu => visible.has(menu.key)).map(({ key, label, route, parent_key }) => ({ key, label, route, parent_key }));
}
