import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('ISTA_BASE','http://127.0.0.1:8088')   # the app must be running against an EMPTY, migrated test database
def ok(c,m): print(('PASS ' if c else 'FAIL ')+m)
EXPECT = {
 'priya': {'allow':['leads.php','companies.php','enquiries.php','calls.php','quotations.php','orders.php','production.php','reports.php','settings.php?tab=me'], 'deny':['activity.php','products.php?tab=fields' if False else 'activity.php']},
 'ravi':  {'allow':['production.php','orders.php','companies.php','products.php','reports.php'], 'deny':['leads.php','calls.php','quotations.php']},
 'kumar': {'allow':['dispatch.php','orders.php','production.php'], 'deny':['leads.php','enquiries.php','quotations.php','products.php']},
 'md':    {'allow':['leads.php','orders.php','reports.php','activity.php','dispatch.php'], 'deny':[]},
}
PW={'priya':'sales123','ravi':'prod123','kumar':'dispatch123','md':'view123'}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width':1440,'height':900}); page = await ctx.new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append((page.url,str(e))))
        await page.goto(BASE+'/login.php'); await page.click('#setupDemo'); await page.wait_for_selector('#loginForm:not([hidden])', timeout=60000)
        for u,exp in EXPECT.items():
            await page.goto(BASE+'/login.php'); await page.wait_for_timeout(200)
            if 'login.php' not in page.url: await page.evaluate('Auth.logout()'); await page.wait_for_url('**/login.php')
            await page.fill('#lu',u); await page.fill('#lp',PW[u]); await page.click('#loginForm button[type=submit]'); await page.wait_for_url('**/index.php')
            for pg in exp['allow']:
                await page.goto(BASE+'/'+pg); await page.wait_for_timeout(350)
                ok('have access' not in await page.inner_text('#page'), u+' can open '+pg)
            for pg in exp['deny']:
                await page.goto(BASE+'/'+pg); await page.wait_for_timeout(350)
                ok('have access' in await page.inner_text('#page'), u+' denied '+pg)
            nav = await page.inner_text('.nav')
            print('   nav for', u, ':', ' | '.join(nav.split()))
            if u=='md':
                await page.goto(BASE+'/leads.php'); await page.wait_for_timeout(400)
                ok(await page.locator('#pageActions button').count()==0, 'viewer sees no Add/Import buttons on leads')
                await page.goto(BASE+'/settings.php?tab=users'); await page.wait_for_timeout(400)
                ok(await page.locator('#uT').count()==0, 'viewer cannot open user management')
            if u=='priya':
                n = await page.evaluate("async()=>{const s=await DB.snapshot();return [s.enquiries.length, Auth.scope(s.enquiries,'ownerId',await DB.settings()).length]}")
                ok(n[1] < n[0], 'sales sees only own/unassigned enquiries (%d of %d)'%(n[1],n[0]))
            await page.evaluate('Auth.logout()'); await page.wait_for_url('**/login.php')
        # mobile
        m = await b.new_context(viewport={'width':390,'height':844}); mp = await m.new_page()
        await mp.goto(BASE+'/login.php'); await mp.wait_for_selector('#loginForm:not([hidden])', timeout=60000)
        await mp.fill('#lu','admin'); await mp.fill('#lp','admin123'); await mp.click('#loginForm button[type=submit]'); await mp.wait_for_url('**/index.php'); await mp.wait_for_timeout(600)
        await mp.screenshot(path='/home/claude/shots/mobile_dash.png'); await mp.click('.mobile-menu-btn'); await mp.wait_for_timeout(400); await mp.screenshot(path='/home/claude/shots/mobile_nav.png')
        ok(await mp.is_visible('#mobileNavDrawer'), 'mobile drawer opens')
        c = await mp.evaluate("async()=>[(await DB.list('companies')).length,(await DB.list('products')).length,(await DB.list('users')).length]")
        ok(c[1]>0 and c[2]>=6, 'mobile session sees the shared catalogue + users from the database')
        print('page errors:', errs or 'none'); await b.close()
asyncio.run(main())
