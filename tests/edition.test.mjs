import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractRulePhotos } from '../scripts/deepseek-rules.mjs'
import { changeKey, createRulePack, parseDraft, parseChange, profileOf, chinaCityChanges,
  supportedDeeds, parseRulePack } from '../src/features/rules/ruleLibrary.ts'
import { newSession } from '../src/game/ledger.ts'
import { addTable, movePlayerTo, settleLanding, advanceTurn, changeBuildings, redemptionPrice, streetRent } from '../src/game/table.ts'
import { getDemoScenarios } from '../src/features/demo/demoSession.ts'

test('中国城市版按走棋位置匹配，经典棋盘和旧规则包保持不变', () => {
  const pack = createRulePack('China Cities', chinaCityChanges)
  const saved = parseRulePack(JSON.parse(JSON.stringify(pack)))
  const { board, decks } = profileOf(saved)
  assert.equal(board.length, 40)
  assert.equal(supportedDeeds.length, 28)
  assert.equal(new Set(supportedDeeds.map(d => board[d.position].name)).size, 28)
  assert.deepEqual([1,3,5,12,37,39].map(i=>board[i].name),
    ['Jixi','Nanjing','Chongqing Station','China Electric','Guangzhou','Shanghai'])
  assert.equal(board[39].id, 'boardwalk')
  assert.match(decks.chance[0].description, /Shanghai/)
  assert.match(getDemoScenarios(profileOf(saved))[1].description, /Nanjing/)
  assert.equal(profileOf().board[39].name, 'Boardwalk')
  const old = parseRulePack({ ...pack, changes: [{ field:'deedPrice', tileId:'baltic', value:80 }] })
  assert.equal(profileOf(old).board[3].price, 80)
  assert.equal(profileOf(old).board[3].name, 'Baltic Avenue')
})

test('模拟接口响应，棋盘名称和价格与地契租金合并，保留实拍依据', async () => {
  const changes = [
    {position:3, values:{deedName:'Nanjing',deedPrice:'80'}, photo:1,evidence:'Nanjing 80'},
    {position:3, values:{streetBaseRent:6,setRent:8,rent1:25,rent2:65,rent3:190,rent4:330,hotelRent:460,buildCost:55},
      photo:2,evidence:'Nanjing 6 8 25 65 190 330 460 55'},
    {field:'goReward',value:300,photo:1,evidence:'GO 300'},
  ]
  const response = await extractRulePhotos(['a','b'], supportedDeeds, 'mock', async (_,request) => {
    assert.match(JSON.parse(request.body).messages[1].content[0].text, /"position":39/)
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({changes,notes:[]})}}]})
  })
  const draft = parseDraft(response,2)
  assert.equal(draft.changes.length,11)
  assert.equal(draft.changes.find(x=>x.field==='rent1').photo,2)
  const {rules,board,decks}=profileOf(createRulePack('Test',draft.changes))
  assert.match(decks.chance[1].description,/300/)
  const tile=board[3]
  assert.deepEqual(tile.rents,[6,25,65,190,330,460])
  assert.equal(tile.mortgage,40)
  assert.equal(streetRent(tile,0,true,rules),8)
  let game=addTable(newSession(rules,['A','B'],1500))
  const [a,b]=game.players
  for(const i of [1,3]){
    game=movePlayerTo(game,rules,board,undefined,a.id,i)
    game=settleLanding(game,rules,board,'buy')
  }
  assert.equal(game.players[0].balance,1360)
  for(const amount of [8,25,65,190,330,460]){
    const landed=movePlayerTo(advanceTurn(game),rules,board,undefined,b.id,3)
    assert.equal(landed.players[1].balance,1500-amount)
    assert.match(landed.entries[0].note,/Nanjing/)
    if(amount===460) break
    const cash=game.players[0].balance
    game=changeBuildings(game,rules,board,'baltic',1)
    assert.equal(game.players[0].balance,cash-55)
    game=changeBuildings(game,rules,board,'mediterranean',1)
  }
})

test('拒绝事件格、错位、越界、非街道租金和非法金额', () => {
  for (const item of [
    {position:0,field:'deedName',value:'City'}, {position:40,field:'deedPrice',value:1},
    {position:3,tileId:'boardwalk',field:'deedPrice',value:1},
    {position:5,field:'rent1',value:1}, {position:12,field:'hotelRent',value:1},
    {position:3,field:'deedName',value:'  '}, {position:3,field:'rent2',value:-1},
  ]) assert.throws(()=>parseChange(item))
  const row={position:3,photo:1,field:'deedName',value:'Nanjing',evidence:'Nanjing'}
  const draft=parseDraft({changes:[row,{...row,value:'Other'}, {...row,field:'deedPrice',value:90},
    {...row,position:1,photo:2}, {...row,position:8,evidence:''}],notes:[]},1)
  assert.deepEqual(draft.changes,[])
  assert.ok(draft.notes.length)
})

test('完整棋盘金额和租金可一起导入导出，不受旧的 40 条上限影响',()=>{
  const list=supportedDeeds.flatMap(d=>['deedName','deedPrice',...(d.kind==='street'?
    ['streetBaseRent','setRent','rent1','rent2','rent3','rent4','hotelRent','buildCost']:[])]
    .map(field=>parseChange({position:d.position,field,value:field==='deedName'?d.name:123})))
  const pack=createRulePack('All',list)
  assert.equal(new Set(list.map(changeKey)).size,232)
  assert.deepEqual(parseRulePack(JSON.parse(JSON.stringify(pack))),pack)
  assert.ok(Buffer.byteLength(JSON.stringify(pack))<65536)
})

test('赎回时仅将不能整除的利息向上取整', ()=>{
  const {board,rules}=profileOf(createRulePack('China Cities',chinaCityChanges))
  assert.equal(redemptionPrice(board[39],rules),220)
  assert.equal(redemptionPrice(board[3],rules),33)
  assert.equal(redemptionPrice(board[37],rules),193)
})
