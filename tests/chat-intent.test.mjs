import test from 'node:test';import assert from 'node:assert/strict';import {parseChatIntent} from '../src/chat-intent.ts';
test('Vietnamese explicit servings and time are read, strict shopping goal recognized',()=>{assert.deepEqual(parseChatIntent('Nhà 3 người, nấu gì trong 20 phút không cần mua thêm?'),{goal:'no_purchase',servings:3,maxMinutes:20})});
test('No inference of unstated qty or time',()=>{assert.deepEqual(parseChatIntent('Món hôm nay ngon không?'),{goal:undefined});assert.equal(parseChatIntent('Nhanh gọn thôi').goal,'quick')});
