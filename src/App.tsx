import { useEffect, useState, type ComponentProps } from 'react'
import { c1009US2017 } from './data/boards/c1009-us-2017.ts'
import { applyPayment, newSession, undoPayment, type Payment, type Session } from './game/ledger.ts'
import { loadSession, saveSession, SESSION_STORAGE_KEY } from './storage/session.ts'
import { Icon } from './components/Icon.tsx'
import { ConfirmDialog, type Confirmation } from './components/ConfirmDialog.tsx'
import { SetupForm } from './features/setup/SetupForm.tsx'
import { PaymentForm } from './features/bank/PaymentForm.tsx'
import { accountName, Ledger } from './features/history/Ledger.tsx'
import { RulesView } from './features/rules/RulesView.tsx'

type Screen = 'home' | 'bank' | 'history' | 'rules'
type Prefill = ComponentProps<typeof PaymentForm>['initial']

const routes = [
  { id: 'home', title: '总览', icon: 'home' },
  { id: 'bank', title: '银行', icon: 'bank' },
  { id: 'history', title: '流水', icon: 'history' },
  { id: 'rules', title: '规则', icon: 'rules' },
] as const

const rules = c1009US2017
const money = new Intl.NumberFormat('zh-CN')
const playerColors = ['sage', 'peach', 'lavender', 'blue', 'yellow', 'pink'] as const

function getInitialSession(): { session: Session | null; error: string } {
  try {
    const session = loadSession()
    if (session && (session.rulePack.id !== rules.id || session.rulePack.revision !== rules.revision)) {
      throw new Error('这份存档使用了不同版本的规则包，请在对应版本中打开。')
    }
    return { session, error: '' }
  } catch (error) {
    return { session: null, error: error instanceof Error ? error.message : '无法读取本机存档。' }
  }
}

function Hero({ session }: { session: Session | null }) {
  return <section className="hero" aria-label="大富翁助手">
    <div className="hero-copy">
      <span className="hero-chip"><span />实体桌游 · C1009</span>
      <h1>{session ? '桌面银行' : '大富翁助手'}</h1>
      <p>{session ? '在桌上走棋，在这里记账。' : '给实体大富翁用的桌面银行。\n收付款、查余额、纠正上一笔，都在同一个地方。'}</p>
      {session && <p className="hero-meta">{session.players.length} 位玩家 <span>·</span> 本机对局</p>}
    </div>
    <div className="hero-art" aria-hidden="true">
      <div className="art-orbit" />
      <div className="art-board">
        <span /><span /><span /><span /><span /><span /><span /><span />
        <div className="art-board-center"><Icon name="bank" size={54} /></div>
      </div>
      <div className="art-die"><Icon name="dice" size={52} /></div>
      <div className="art-coin">¤</div>
      <span className="art-star">✦</span>
    </div>
  </section>
}

export function App() {
  const [initial] = useState(getInitialSession)
  const [session, setSession] = useState(initial.session)
  const [screen, setScreen] = useState<Screen>('home')
  const [setupOpen, setSetupOpen] = useState(false)
  const [prefill, setPrefill] = useState<Prefill>()
  const [formKey, setFormKey] = useState(0)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)

  useEffect(() => {
    function onStorageChange(event: StorageEvent) {
      if (event.key !== null && event.key !== SESSION_STORAGE_KEY) return
      try {
        const stored = loadSession()
        if (stored?.id !== session?.id || stored?.revision !== session?.revision) setStale(true)
      } catch { setStale(true) }
    }
    window.addEventListener('storage', onStorageChange)
    return () => window.removeEventListener('storage', onStorageChange)
  }, [session])

  function navigate(next: Screen) {
    setSetupOpen(false)
    setScreen(next)
    setNotice('')
    if (next === 'bank') {
      setPrefill(undefined)
      setFormKey(key => key + 1)
    }
  }

  function openPayment(initialValues: Prefill) {
    navigate('bank')
    setPrefill(initialValues)
  }

  function commit(next: Session) {
    if (stale) throw new Error('对局已在其他标签页更新，请刷新后继续。')
    // 保存成功后再显示新余额，失败时保留当前界面和已保存的数据。
    saveSession(next, session)
    setSession(next)
  }

  function startGame(names: string[], balance: number) {
    const next = newSession(rules, names, balance)
    function finish() {
      commit(next)
      navigate('home')
      setNotice('新对局已开始。')
    }
    if (!session) return finish()
    setConfirmation({
      title: '开始新对局？',
      description: '新对局会替换本机当前的对局和交易流水。请先确认本局已经结束。',
      action: '替换并开始',
      run: finish,
    })
  }

  function pay(payment: Payment) {
    if (!session) return
    commit(applyPayment(session, payment))
    setScreen('history')
    setNotice(`付款已记录 · ¤ ${money.format(payment.amount)}`)
  }

  const lastPayment = session?.entries.find(entry => !entry.undoneAt)

  function confirmUndo() {
    if (!session || !lastPayment) return
    const game = session
    setConfirmation({
      title: '撤销最近一笔？',
      description: `${accountName(game, lastPayment.from)} → ${accountName(game, lastPayment.to)} · ¤ ${money.format(lastPayment.amount)}。撤销后会恢复这笔付款前的余额，流水保留已撤销标记。`,
      action: '确认撤销',
      run: () => {
        commit(undoPayment(game))
        setNotice('已撤销最近一笔，余额已恢复。')
      },
    })
  }

  const section = routes.find(route => route.id === screen)!
  const displaySetup = !session || setupOpen

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">跳到主要内容</a>
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><Icon name="dice" size={26} /></span><div><strong>大富翁助手</strong><small>桌游工具箱</small></div></div>
        <p className="sidebar-label">工作台</p>
        <nav aria-label="应用导航" className="nav">
          {routes.map(route => <button type="button" key={route.id} className="nav-item" aria-current={!setupOpen && screen === route.id ? 'page' : undefined} onClick={() => navigate(route.id)}>
            <Icon name={route.icon} /><span>{route.title}</span>
          </button>)}
        </nav>
        <div className="sidebar-bottom"><span>美式经典版</span><strong>C1009</strong><small>首版试玩 · v0.1</small></div>
      </aside>
      <main className="workspace" id="main">
        <header className="topbar">
          <div className="topbar-title"><span>工作台</span><span aria-hidden="true">/</span><strong>{setupOpen ? '新开一局' : section.title}</strong></div>
          <div className="topbar-actions">
            <span className="status-pill" data-active={!!session && !stale}><span />{initial.error || stale ? '请检查存档' : session ? '已保存在本机' : '本机模式'}</span>
            {session && !setupOpen && <button type="button" className="button button-secondary new-game" onClick={() => { setSetupOpen(true); setNotice('') }}><Icon name="plus" size={17} />新开一局</button>}
          </div>
        </header>
        {notice && <p role="status" className="notice">{notice}</p>}
        {stale && <div className="save-warning" role="alert">此对局已在其他标签页更新。<button type="button" className="text-button" onClick={() => window.location.reload()}>刷新并读取最新存档</button></div>}
        {initial.error && <div className="save-warning" role="alert">{initial.error}</div>}

        {screen === 'rules' && !setupOpen ? <RulesView rules={rules} /> : displaySetup ? <>
          <Hero session={null} />
          <div className="content-grid">
            <section className="panel setup-panel">
              <p className="eyebrow">新对局</p>
              <h2>设置这局游戏</h2>
              {!initial.error && <SetupForm rules={rules} onStart={startGame} onCancel={setupOpen ? () => setSetupOpen(false) : undefined} />}
              {initial.error && <p className="muted">请先恢复可用的本机存档。</p>}
            </section>
            <section className="panel guide-panel">
              <p className="eyebrow">快速开始</p>
              <h2>把银行交给助手</h2>
              <ol className="steps">
                <li><span>01</span><div><strong>添加玩家</strong><p>每人设置同样的开局资金。</p></div></li>
                <li><span>02</span><div><strong>录入交易</strong><p>走棋照常进行，收付时打开银行。</p></div></li>
                <li><span>03</span><div><strong>核对流水</strong><p>随时查记录，误操作可撤销最近一笔。</p></div></li>
              </ol>
              {!initial.error && !setupOpen && <button className="button button-secondary" type="button" onClick={() => {
                try { startGame(['玩家甲', '玩家乙'], rules.setup.startingBalance) }
                catch (error) { setNotice(error instanceof Error ? error.message : '无法开始试玩。') }
              }}>用两位示例玩家试玩 <Icon name="arrow" size={17} /></button>}
            </section>
          </div>
        </> : screen === 'home' && session ? <>
          <Hero session={session} />
          <section className="players-section">
            <div className="section-heading"><div><p className="eyebrow">本局玩家</p><h2>玩家余额</h2></div>
              <button type="button" className="button button-primary" onClick={() => openPayment(undefined)}><Icon name="transfer" size={17} />记一笔</button></div>
            <div className="player-grid">
              {session.players.map((player, index) => <article className="player-card" key={player.id}>
                <div className="player-identity"><span className={`avatar ${playerColors[index % playerColors.length]}`}>{Array.from(player.name)[0]}</span><strong>{player.name}</strong></div>
                <div className="balance"><span aria-label="游戏币">¤</span> {money.format(player.balance)}</div>
                <button className="text-button" type="button" aria-label={`从 ${player.name} 转账`} onClick={() => openPayment({ mode: 'transfer', playerId: player.id })}>转账 <Icon name="arrow" size={15} /></button>
              </article>)}
            </div>
          </section>
          <div className="content-grid">
            <section className="panel">
              <div className="section-heading"><h2>最近流水</h2><button type="button" className="text-button" onClick={() => navigate('history')}>查看全部 <Icon name="arrow" size={15} /></button></div>
              <Ledger session={session} limit={3} />
            </section>
            <section className="panel">
              <p className="eyebrow">常用操作</p>
              <h2>棋盘快捷记账</h2>
              <div className="shortcut-list">{rules.boardEvents.map(({ id, name, effect }) => {
                if (effect.kind !== 'bank-payment') return null
                const income = effect.direction === 'from-bank'
                return <button className="shortcut" type="button" key={id} onClick={() => openPayment({ mode: income ? 'income' : 'expense', amount: effect.amount, note: name })}>
                  <span>{id === 'go' ? '经过或到达起点' : name}</span><strong className={income ? 'positive' : 'negative'}>{income ? '+' : '−'}{effect.amount}</strong><Icon name="arrow" size={16} />
                </button>
              })}</div>
            </section>
          </div>
        </> : screen === 'bank' && session ? <div className="content-grid bank-grid">
          <section className="panel"><p className="eyebrow">银行工作台</p><h1 className="page-heading">记一笔</h1>
            <PaymentForm key={formKey} session={session} onPay={pay} initial={prefill} />
          </section>
          <section className="panel">
            <p className="eyebrow">核对账户</p><h2>当前余额</h2>
            <ul className="balance-list">{session.players.map((player, index) => <li key={player.id}>
              <span className={`avatar ${playerColors[index % playerColors.length]}`}>{Array.from(player.name)[0]}</span>
              <strong>{player.name}</strong><span>¤ {money.format(player.balance)}</span>
            </li>)}</ul>
          </section>
        </div> : session && <section className="panel history-panel">
          <div className="section-heading"><div><p className="eyebrow">本局记录</p><h1 className="page-heading">交易流水</h1></div>
            <button type="button" className="button button-secondary" disabled={!lastPayment || stale} onClick={confirmUndo}><Icon name="undo" size={17} />撤销最近一笔</button></div>
          <Ledger session={session} />
        </section>}
        <footer className="footer"><span>大富翁助手 · 桌面银行</span><span>v0.1 · C1009</span></footer>
      </main>
      {confirmation && <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />}
    </div>
  )
}
