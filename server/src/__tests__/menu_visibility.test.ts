import { describe, expect, it } from 'vitest';
import { visibleMenus, MenuEntry } from '../access/menus';

const parent: MenuEntry = { key: 'reports', label: 'Reports', route: '/reports', selected: false, has_children: true };
const child: MenuEntry = { key: 'report.logs', label: 'Logs', route: '/logs', parent_key: 'reports', required_permission: 'scan_logs.view_own', selected: true };
describe('Menu hierarchy visibility', () => {
    it('includes unselected ancestors for a selected authorized child', () => {
        expect(visibleMenus([parent, child], ['scan_logs.view_all']).map(menu => menu.key)).toEqual(['reports', 'report.logs']);
    });
    it('hides empty containers and rejects inaccessible or missing ancestors', () => {
        expect(visibleMenus([{ ...parent, selected: true }, { ...child, selected: false }], ['scan_logs.view_all'])).toEqual([]);
        expect(visibleMenus([parent, child], [])).toEqual([]);
        expect(visibleMenus([child], ['scan_logs.view_all'])).toEqual([]);
        expect(visibleMenus([{ ...parent, required_permission: 'role.manage' }, child], ['scan_logs.view_all'])).toEqual([]);
    });
    it('handles nested parents, import-only access and invalid cycles safely', () => {
        const middle = { ...parent, key: 'middle', parent_key: 'reports' };
        const leaf = { ...child, key: 'user.manage', parent_key: 'middle', required_permission: 'user.manage' };
        expect(visibleMenus([parent, middle, leaf], ['user.import']).map(menu => menu.key)).toEqual(['reports', 'middle', 'user.manage']);
        expect(visibleMenus([{ ...parent, parent_key: 'middle' }, middle, leaf], ['user.import'])).toEqual([]);
    });
});
