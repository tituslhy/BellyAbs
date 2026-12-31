import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate} from '../scripts/estimate.mjs'

test('mocked Luna response omits prices, includes references, keeps unknowns', async()=>{
  const meal=await estimate('rice','test',async (url,options)=>{
    const body=JSON.parse(options.body)
    assert.equal(body.model,'gpt-6-luna')
    assert.equal(body.store,false)
    assert.equal(body.input,'rice')
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',
      text:JSON.stringify({name:'Rice',kind:'food',basis:'one bowl',kcal:210,fibre:-2,cents:999}),
      annotations:[{type:'url_citation',url:'https://example.org/rice'}]}]}]})
  })
  assert.equal(meal.kcal,210)
  assert.equal(meal.fibre,null)
  assert.equal(meal.cents,undefined)
  assert.match(meal.source,/example.org/)
})
