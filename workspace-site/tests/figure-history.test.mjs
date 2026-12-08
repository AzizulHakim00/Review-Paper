import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FigureHistory} from '../dist/figure-history.js';
test('undo and redo preserve server versions',()=>{
  const figure={id:'a',title:'Start',version:3,body:{nodes:[],edges:[]}};
  const h=new FigureHistory(figure);
  figure.title='Edited';h.record(figure);
  assert.equal(h.undo().title,'Start');assert.equal(h.redo().title,'Edited');
  assert.equal(figure.version,3);
});
test('new edit clears redo and snapshots are isolated',()=>{
  const f={id:'a',title:'Start',body:{nodes:[],edges:[]}};
  const h=new FigureHistory(f);f.title='Second';h.record(f);
  const old=h.undo();old.title='Third';h.record({...f,...old});
  assert.equal(h.redo(),null);assert.equal(h.undo().title,'Start');
});
