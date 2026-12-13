"""Momentum: смоук-тесты. Открывают приложение в настоящем браузере и проверяют главные сценарии.
Запуск: python -m http.server 8765 & python tests/smoke.py http://localhost:8765/index.html"""
import sys, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/index.html'
fails = []
def check(name, ok, extra=''):
    print(('✅ ' if ok else '❌ ') + name + (' — ' + str(extra) if extra and not ok else ''))
    if not ok: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 400, 'height': 860})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/cdn.jsdelivr.net/**', lambda r: r.abort())          # облако в тестах не нужно
    pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    # старые данные (миграция из первой версии)
    pg.goto(URL.replace('index.html', 'manifest.json'))
    pg.evaluate("localStorage.setItem('momentum_v1',JSON.stringify({tasks:[{id:77,text:'Старая задача',done:false,priority:'p1'}],habits:[],notes:[],projects:[]}))")
    pg.goto(URL); pg.wait_for_timeout(1500)
    check('Приложение загрузилось без ошибок', not errs, errs)
    check('Старые данные перенесены', 'Старая задача' in pg.evaluate("S.tasks.map(t=>t.text).join('|')"))
    check('Нет навязчивых окон при запуске', pg.evaluate("_sheetStack.length") == 0, pg.evaluate("_sheetStack"))
    check('Светлый дизайн по умолчанию', pg.evaluate("[S.theme,S.accent].join()") == 'light,sun')
    # быстрый ввод задачи
    pg.fill('#quickIn', 'Тестовая задача завтра в 9'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    t = pg.evaluate("(S.tasks.find(t=>t.text.startsWith('Тестовая'))||{})")
    check('Быстрый ввод задачи с датой и временем', t.get('time') == '09:00' and bool(t.get('date')), t)
    # деньги
    pg.click('[data-nav="finance"]'); pg.wait_for_timeout(300)
    for q in ['обед 45000', 'обед 45000', 'такси 25к', '+зарплата 8 млн']:
        pg.fill('#finQuick', q); pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
    f = pg.evaluate("({n:S.fin.tx.length,inc:finMonthSum(finYM(0)).inc,exp:finMonthSum(finYM(0)).exp})")
    check('Расходы и доходы записываются', f == {'n': 4, 'inc': 8000000, 'exp': 115000}, f)
    check('Подсказка частого расхода', len(pg.evaluate("quickSuggest(6)")) >= 1)
    pg.click('[data-qsug="0"]'); pg.wait_for_timeout(200)
    n0 = pg.evaluate("S.fin.tx.length"); pg.click('[data-qexp]'); pg.wait_for_timeout(200)
    check('Частый расход в один тап', pg.evaluate("S.fin.tx.length") == n0 + 1)
    # центральная «+» и «Назад»
    pg.click('#navFab'); pg.wait_for_timeout(300)
    check('Кнопка «+» открывает меню', pg.evaluate("_sheetStack.includes('addOverlay')"))
    pg.go_back(); pg.wait_for_timeout(300)
    check('«Назад» закрывает окно, а не приложение', pg.evaluate("_sheetStack.length") == 0)
    pg.go_back(); pg.wait_for_timeout(300)
    check('«Назад» возвращает на «Сегодня»', pg.evaluate("curTab") == 'today')
    # секретарь
    pg.click('#secEntry'); pg.wait_for_timeout(300)
    check('Секретарь открывается', pg.evaluate("curTab") == 'secretary')
    items = pg.evaluate("buildReminderItems().map(x=>x.key)")
    check('Сводки секретаря в расписании', any(k.startswith('brief@') for k in items) and any(k.startswith('eve@') for k in items), items[:5])
    pg.click('#secBack'); pg.wait_for_timeout(200)
    # иконки вместо эмодзи
    left = pg.evaluate("[...document.getElementById('content').querySelectorAll('*')].filter(e=>!e.closest('.task-text,.habit-name,.fin-tx-t,.note-title,.note-body')).map(e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.nodeValue).join('')).join('').match(/\\p{Extended_Pictographic}/gu)")
    check('В интерфейсе нет эмодзи', not left, left)
    # PIN-код
    pg.click('#settingsBtn'); pg.wait_for_timeout(300); pg.click('#togglePin'); pg.wait_for_timeout(300)
    for d in '1234': pg.click(f'[data-pk="{d}"]'); pg.wait_for_timeout(60)
    pg.wait_for_timeout(400)
    for d in '1234': pg.click(f'[data-pk="{d}"]'); pg.wait_for_timeout(60)
    pg.wait_for_timeout(500)
    check('PIN-код включается', pg.evaluate("pinOn()"))
    pg.reload(); pg.wait_for_timeout(1200)
    check('После перезапуска экран заблокирован', pg.is_visible('#pinLock'))
    for d in '1234': pg.keyboard.press(d)
    pg.wait_for_timeout(400)
    check('Верный PIN открывает приложение', not pg.is_visible('#pinLock'))
    pg.fill('#quickIn', 'проверка клавиатуры'); 
    check('Клавиатура работает после PIN', pg.input_value('#quickIn') == 'проверка клавиатуры')
    # все разделы открываются
    for m in ['calendar', 'projects', 'notes', 'stats', 'pomodoro', 'profile', 'secretary']:
        pg.evaluate("openSheet('moreOverlay')"); pg.wait_for_timeout(200)
        pg.click(f'#moreOverlay [data-more="{m}"]'); pg.wait_for_timeout(200)
    for k in ['habits', 'finance', 'today']:
        pg.click(f'[data-nav="{k}"]'); pg.wait_for_timeout(150)
    check('Все разделы открываются без ошибок', not errs, errs)
    b.close()

print('\nИтог: ' + ('всё в порядке' if not fails else 'ошибок: %d' % len(fails)))
sys.exit(1 if fails else 0)
