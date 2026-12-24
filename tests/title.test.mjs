import test from 'node:test';
import assert from 'node:assert/strict';
import {publicPdfTitle,responseFileName} from '../web/src/library.js';
test('PDF title prefers named download and decodes filename dispositions',()=>{
 assert.equal(responseFileName('attachment; filename="Robotics Notes.pdf"'),'Robotics Notes.pdf');
 assert.equal(responseFileName("attachment; filename*=UTF-8''Robotics%20Notes.pdf"),'Robotics Notes.pdf');
 assert.equal(publicPdfTitle('Robotics_Notes.pdf','https://example.com/download'),'Robotics Notes');
});
test('UUID and generic URLs fall back to meaningful metadata or domain',()=>{
 const url='https://example.com/8ae04fba-dbc2-4aeb-acec-606caa4888de.pdf';
 assert.equal(publicPdfTitle('8ae04fba-dbc2-4aeb-acec-606caa4888de.pdf',url,'A robotics paper'),'A robotics paper');
 assert.equal(publicPdfTitle('download.pdf',url),'PDF from example.com');
 assert.equal(publicPdfTitle('download.pdf','https://example.com/lecture-notes.pdf'),'lecture notes');
});
