import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { JWT_SECRET } from '../config';
vi.mock('../db', () => ({ pool: { query: vi.fn() } }));
vi.mock('../access/repository', async () => ({ getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions) }));
import { pool } from '../db';
import users from '../routes/users';
const app = express();
app.use('/api/users', users);
describe('Legacy password-bearing imports migration', () => {
    it('rejects legacy password rows with migration guidance and no writes', async () => {
        const wb = new ExcelJS.Workbook();
        const sheet = wb.addWorksheet('Users');
        sheet.addRow(['Full Name', 'Employee ID', 'Username', 'Role', 'Plant', 'Email', 'Assigned PC', 'Password']);
        sheet.addRow(['Old User', 'EMP1', 'old', 'operator', 'KIIC', '', '', 'StrongPass#2026']);
        const response = await request(app).post('/api/users/bulk-import').set('Authorization', 'Bearer ' + jwt.sign({ id: 1 }, JWT_SECRET)).attach('file', Buffer.from(await wb.xlsx.writeBuffer()), 'legacy.xlsx');
        expect(response.status).toBe(409);
        expect(response.body.code).toBe('template_migration_required');
        expect(pool.query).not.toHaveBeenCalled();
    });
    it('generates the replacement template without password columns', async () => {
        vi.mocked(pool.query).mockResolvedValue({rows:[{id:4,name:'Operator',workstation_bound:true,requires_employee_id:true}]} as never);
        const response=await request(app).get('/api/users/template').set('Authorization','Bearer '+jwt.sign({id:1},JWT_SECRET)).buffer(true).parse((response,done)=>{const chunks:Buffer[]=[];response.on('data',chunk=>chunks.push(Buffer.from(chunk)));response.on('end',()=>done(null,Buffer.concat(chunks)));});
        expect(response.status).toBe(200);const book=new ExcelJS.Workbook();await book.xlsx.load(response.body as ExcelJS.Buffer);expect(book.getWorksheet('Users')!.getRow(1).values).not.toContain('Password');expect(book.getWorksheet('_Roles')!.state).toBe('veryHidden');
    });
});
