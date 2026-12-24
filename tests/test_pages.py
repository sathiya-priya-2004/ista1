import asyncio, json
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('ISTA_BASE','http://127.0.0.1:8088')   # the app must be running against an EMPTY, migrated test database
PAGES=['index.php','leads.php','companies.php','company-form.php','enquiries.php','enquiry-form.php','calls.php','calls.php?tab=followups','calls.php?tab=calendar','calls.php?tab=history',
 'quotations.php','orders.php','production.php','production.php?tab=design','production.php?tab=packing','production.php?tab=qc','production.php?tab=all',
 'dispatch.php','dispatch.php?tab=list','dispatch.php?tab=lr','dispatch.php?tab=feedback','reports.php']+['reports.php?r='+r for r in ['products','leads','pipeline','quotes','people','followups','production','qc','delivery','feedback']]+[
 'products.php','products.php?tab=categories','products.php?tab=fields','settings.php','settings.php?tab=numbering','settings.php?tab=sources','settings.php?tab=units','settings.php?tab=users','settings.php?tab=backup','settings.php?tab=me','activity.php']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width':1440,'height':900}, accept_downloads=True)
        page = await ctx.new_page()
        errs=[]
        page.on('console', lambda m: errs.append((page.url,m.text)) if m.type=='error' else None)
        page.on('pageerror', lambda e: errs.append((page.url,'PAGEERROR '+str(e))))
        await page.goto(BASE+'/login.php'); await page.wait_for_timeout(400)
        if await page.is_visible('#setupDemo'):
            await page.click('#setupDemo'); await page.wait_for_selector('#loginForm:not([hidden])', timeout=60000)
        await page.fill('#lu','admin'); await page.fill('#lp','admin123'); await page.click('#loginForm button[type=submit]')
        await page.wait_for_url('**/index.php'); await page.wait_for_timeout(600)
        # detail pages
        ids = await page.evaluate("""async()=>{const s=await DB.snapshot();return {co:s.companies[0].id,enq:s.enquiries[0].id,q:s.quotations[0].id,o:s.orders[0].id}}""")
        extra=['company.php?id='+ids['co'],'company-form.php?id='+ids['co'],'enquiry.php?id='+ids['enq'],'enquiry-form.php?id='+ids['enq'],'quotation.php?id='+ids['q'],'quotation-form.php?id='+ids['q'],'order.php?id='+ids['o']]
        for pg in PAGES+extra:
            await page.goto(BASE+'/'+pg); await page.wait_for_timeout(450)
            txt = await page.inner_text('#page')
            if 'Loading' in txt[:60] : print('STILL LOADING', pg)
            name=pg.replace('?','_').replace('=','-').replace('&','_')
            if pg in ('leads.php','enquiry-form.php','production.php','order.php?id='+ids['o'],'quotation.php?id='+ids['q'],'calls.php','dispatch.php?tab=list','reports.php','company.php?id='+ids['co'],'enquiry.php?id='+ids['enq']):
                await page.screenshot(path='/home/claude/shots/'+name[:40]+'.png', full_page=True)
        for e in errs: print(e)
        print('pages checked', len(PAGES+extra))
        await b.close()
asyncio.run(main())
