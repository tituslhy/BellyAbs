import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDescription,localMatch,searchMeal} from '../src/estimate'
import {blankEntry} from '../src/diary'

test('Doom two-piece meal differs from burger and box; menu prices are never assumed',()=>{
  for(const input of ['KFC Doom 2 piece meal, $13.95','I had the Doom 2-piece meal S$13.95','KFC Doom Chicken 2 pcs Meal SGD 13.95']){
    const {name,cents}=parseDescription(input)
    assert.equal(cents,1395)
    assert.equal(localMatch(name,[])?.kcal,970)
    assert.equal(localMatch(name,[])?.cents,undefined)
  }
  assert.equal(localMatch('KFC Doom Burger Meal',[])?.kcal,1030)
  assert.equal(localMatch('Doom 2 pc box',[]),undefined)
  assert.equal(localMatch('Doom Burger Meal without fries',[]),undefined)
})

test('favourites and explicit amounts including zero',()=>{
  const fav={...blankEntry('2026-12-24'),name:'Chicken rice',cents:750}
  assert.equal(localMatch('chicken rice',[fav]),fav)
  assert.equal(parseDescription('coffee $0').cents,0)
  assert.equal(parseDescription('coffee').cents,null)
  assert.equal(parseDescription('tea $2 and coffee $3').cents,null)
})

test('where there is no lookup server, the app says that lookup is off',async t=>{
  let status=0
  t.mock.method(globalThis,'fetch',async()=>new Response('Not found',{status}))
  const search=()=>searchMeal('laksa',new AbortController().signal)
  for(status of [404,405,503]) await assert.rejects(search(),/Cloud lookup is off/,String(status))
  status=500
  await assert.rejects(search(),/Try again/)
})
