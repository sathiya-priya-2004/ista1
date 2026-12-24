import asyncio, json, re, os, base64, tempfile
FX = tempfile.mkdtemp(prefix='ista_fx_')
def _fx(name, data):
    p = os.path.join(FX, name)
    with open(p, 'wb') as fh: fh.write(data)
    return p
REF_PNG = _fx('ref.png', base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='))
FAKE_PNG = _fx('fake.png', b'this is not really an image')
LR_PDF = _fx('lr.pdf', b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('ISTA_BASE','http://127.0.0.1:8088')   # the app must be running against an EMPTY, migrated test database
def ok(c,m): print(('PASS ' if c else 'FAIL ')+m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width':1440,'height':900}, accept_downloads=True)
        page = await ctx.new_page(); errs=[]
        page.on('console', lambda m: errs.append((page.url,m.text)) if m.type=='error' else None)
        page.on('pageerror', lambda e: errs.append((page.url,'PAGEERROR '+str(e))))
        async def toast_text():
            await page.wait_for_timeout(300); return ' | '.join(await page.locator('.toast').all_inner_texts())
        await page.goto(BASE+'/login.php'); await page.click('#setupDemo'); await page.wait_for_selector('#loginForm:not([hidden])', timeout=60000)
        await page.fill('#lu','admin'); await page.fill('#lp','wrong'); await page.click('#loginForm button[type=submit]'); await page.wait_for_timeout(300)
        ok(await page.is_visible('#loginErr'), 'wrong password rejected')
        await page.fill('#lp','admin123'); await page.click('#loginForm button[type=submit]'); await page.wait_for_url('**/index.php')
        # --- lead add + duplicate
        await page.goto(BASE+'/leads.php'); await page.wait_for_selector('#leadTable .data-table'); await page.wait_for_timeout(300); await page.click('#pageActions .btn-primary')
        m = page.locator('.prod-modal').last
        await m.locator('[data-k=companyName]').fill('Grace Hospital Test'); await m.locator('#lPhones input').first.fill('9843012345')
        await m.locator('[data-k=sourceId]').select_option(index=1); await m.locator('[data-k=contactName]').fill('Anu'); await m.locator('[data-k=city]').fill('Tiruppur'); await m.locator('[data-k=state]').fill('Tamil Nadu')
        await m.locator('.prod-modal-foot .btn-primary').click()
        try:
            await page.wait_for_selector('.dup-box', timeout=4000); ok(True, 'duplicate warning shown for existing phone')
        except Exception as ex:
            ok(False, 'duplicate warning; modals=%d toasts=%s'%(await page.locator('.prod-modal').count(), await page.locator('.toast').all_inner_texts()))
        await m.locator('#lPhones input').first.fill('9000011111'); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(600)
        ok('added' in (await toast_text()), 'lead saved after review')
        await page.fill('[data-q]','Grace Hospital'); await page.wait_for_timeout(400)
        await page.locator('[data-conv]').first.click(); m = page.locator('.prod-modal').last
        await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_url('**/enquiry-form.php*', timeout=8000)
        ok('company=' in page.url, 'lead converted → enquiry form for new company')
        # --- enquiry
        await page.locator('.pline [data-lk=productId]').select_option(label='Bath Towel'); await page.wait_for_timeout(300)
        await page.locator('.pline [data-lk=qty]').fill('300')
        await page.locator('.pline [data-mode=Customized]').click(); await page.wait_for_timeout(300)
        await page.locator('.pline [data-spec=color]').fill('Navy'); await page.locator('.pline [data-spec=gsm]').fill('550')
        await page.locator('.pline .lgal input[type=file]').set_input_files(REF_PNG); await page.wait_for_timeout(900)
        ok(await page.locator('.pline .g-item').count()==1, 'reference image uploaded to product line (IndexedDB)')
        await page.locator('#enqGal input[type=file]').set_input_files(FAKE_PNG); await page.wait_for_timeout(800)
        ok('not an allowed file type' in (await toast_text()), 'disguised non-image rejected')
        await page.click('#saveBtn'); await page.wait_for_url('**/enquiry.php?id=*', timeout=8000)
        enq_url = page.url; ok('Bath Towel' in await page.inner_text('#enq'), 'enquiry saved and detail shows product')
        ok(await page.locator('[data-lgal] .g-item').count()==1, 'line image persisted after save')
        # --- quotation
        print('MK', await page.locator('#mkQuote').count(), await page.evaluate("document.querySelectorAll('#mkQuote').length"))
        await page.locator('#mkQuote').click(); await page.wait_for_url('**/quotation-form.php*')
        await page.locator('[data-f=rate]').first.fill('480'); await page.wait_for_timeout(300)
        await page.click('#qSend'); await page.wait_for_timeout(1200)
        await page.wait_for_url('**/quotation.php*'); await page.wait_for_timeout(400)
        ok('Sent' in await page.inner_text('#pageSub'), 'quotation marked sent')
        await page.get_by_role('button', name=re.compile('Create revision')).click(); m=page.locator('.prod-modal').last
        await m.locator('#pmVal').fill('5% discount'); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_url('**/quotation-form.php*')
        await page.locator('[data-f=discountPct]').first.fill('5'); await page.click('#qSend')
        await page.wait_for_url('**/quotation.php*'); await page.wait_for_timeout(300)
        ok(await page.locator('#revTabs button').count()==2, 'R2 created; R1 kept (2 revision tabs)')
        await page.get_by_role('button', name=re.compile('Record acceptance')).click(); m=page.locator('.prod-modal').last
        await m.locator('[data-k=acceptedBy]').fill('Anu (Admin Head)'); await m.locator('[data-k=mode]').select_option(index=1); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(1500)
        ok('Accepted — R2' in await page.inner_text('#qv'), 'acceptance recorded against R2')
        await page.get_by_role('button', name=re.compile('Convert to order')).click(); m=page.locator('.prod-modal').last
        await m.locator('[data-k=expectedDelivery]').fill('2026-12-15'); await m.locator('.prod-modal-foot .btn-primary').click()
        await page.wait_for_url('**/order.php*'); order_url=page.url
        ok('Confirmed' in await page.inner_text('.detail-head'), 'order confirmed from accepted quotation')
        dbl = await page.evaluate("async()=>{const q=(await DB.list('quotations')).find(x=>x.orderId&&x.orderId===new URLSearchParams(location.search).get('id'));try{await Svc.convertToOrder(q.id,{});return 'no-error'}catch(e){return e.message}}")
        ok('Already converted' in dbl, 'double conversion blocked')
        # --- batch
        await page.click('#mkBatch'); m=page.locator('.prod-modal').last
        await m.locator('[data-bl]').first.fill('200'); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(900)
        bid = await page.evaluate("async()=>{const o=new URLSearchParams(location.search).get('id');return (await DB.list('batches',b=>b.orderId===o))[0].id}")
        over = await page.evaluate("async()=>{const o=new URLSearchParams(location.search).get('id');const ord=await DB.get('orders',o);try{await Svc.createBatch(o,{lines:[{lineId:ord.items[0].lineId,qty:500}]});return 'no'}catch(e){return e.message}}")
        ok('left to batch' in over, 'over-batching blocked (partial qty tracked)')
        async def mv(to, note=''):
            return await page.evaluate("async([b,t,n])=>{try{await Svc.moveBatch(b,t,n);return 'ok'}catch(e){return e.message}}", [bid,to,note])
        async def sec(name, data):
            return await page.evaluate("async([b,s,d])=>{try{await Svc.updateBatchSection(b,s,d);return 'ok'}catch(e){return e.message}}", [bid,name,data])
        ok('one stage at a time' in await mv('ready'), 'cannot skip stages (queued -> ready)')
        dg0 = await page.evaluate("async(b)=>{try{await Svc.createDispatch({batchId:b,qty:10,transporter:'X'});return 'no'}catch(e){return e.message}}", bid)
        ok('Packing' in dg0, 'dispatch blocked before packing stage')
        ok(await mv('production')=='ok' and await mv('design')=='ok', 'queued -> production -> design')
        ok('Design / diagram must be Approved' in await mv('packing'), 'design approval required before packing')
        await sec('design', {'status':'Approved','approvedBy':'Customer QA'})
        ok(await mv('packing')=='ok', 'packing allowed after design approval')
        ok('reason' in await mv('design'), 'moving backwards needs a reason')
        ok(await mv('qc')=='ok', 'packing -> qc')
        ok('Packing must be marked Packed' in await mv('ready'), 'ready needs packing marked Packed')
        await sec('packing', {'status':'Packed','packageCount':4})
        gate = await mv('ready')
        ok('QC must be' in gate, 'cannot move to Ready before QC')
        dg = await page.evaluate("async(b)=>{try{await Svc.createDispatch({batchId:b,qty:10,transporter:'X'});return 'no'}catch(e){return e.message}}", bid)
        ok('blocked' in dg, 'dispatch blocked while QC pending')
        await page.goto(BASE+'/production.php?tab=all&open='+bid); await page.wait_for_timeout(800); m=page.locator('.prod-modal').last
        await m.locator('#bTabs button[data-tab=qc]').click(); await page.wait_for_timeout(300)
        await m.locator('[data-sec=qc] [data-k=result]').select_option('Pass')
        for i in range(8): await m.locator('[data-ck="%d"] [data-v=ok]'%i).click()
        await m.locator('[data-save=qc]').click(); await page.wait_for_timeout(700)
        await m.locator('#bTabs button[data-tab=overview]').click(); await page.wait_for_timeout(300)
        await m.locator('[data-k=to]').select_option('ready'); await m.locator('[data-move]').click(); await page.wait_for_timeout(700)
        st = await page.evaluate("async(b)=>(await DB.get('batches',b)).stage", bid); ok(st=='ready', 'QC pass → batch moved to Ready ('+st+')')
        await m.locator('.modal-x').click()
        # --- dispatch partial
        await page.goto(order_url); await page.click('#mkDsp'); m=page.locator('.prod-modal').last
        await m.locator('[data-k=qty]').fill('120'); await m.locator('[data-k=transporter]').fill('VRL Logistics'); await m.locator('[data-k=lrNo]').fill('VRL-99812')
        await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(1500)
        d = page.locator('.prod-modal').last
        await d.locator('#lrGal input[type=file]').set_input_files(LR_PDF); await page.wait_for_timeout(900)
        ok(await d.locator('#lrGal .g-item').count()==1, 'LR copy (PDF) uploaded')
        await d.locator('#dlv [data-k=status]').select_option('Delivered'); await d.locator('#dlv [data-k=receivedBy]').fill('Store keeper'); await d.locator('[data-dsave]').click(); await page.wait_for_timeout(1000)
        d = page.locator('.prod-modal').last
        await d.locator('[data-star="5"]').click(); await d.locator('#fbF [data-k=comments]').fill('Excellent'); await d.locator('[data-fbsave]').click(); await page.wait_for_timeout(600)
        await page.goto(order_url); await page.wait_for_timeout(600)
        head = await page.inner_text('.detail-head'); ok('Partially Dispatched' in head, 'order status derived: Partially Dispatched (120 of 300)')
        # persistence after reload in fresh page
        p2 = await ctx.new_page(); await p2.goto(order_url); await p2.wait_for_timeout(700)
        ok('Partially Dispatched' in await p2.inner_text('.detail-head'), 'data persists across reload/new tab'); await p2.close()
        # --- calls
        await page.goto(BASE+'/calls.php?tab=history'); await page.click('#pageActions .btn-primary'); m=page.locator('.prod-modal').last
        await m.locator('[data-k=companyId]').select_option(index=1); await m.locator('[data-k=outcome]').select_option(index=1); await m.locator('[data-k=pipeline]').select_option('Future')
        await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(400)
        ok(await m.locator('.has-err').count()>0, 'Future classification requires follow-up date')
        await m.locator('[data-k=nextFollowUp]').fill('2026-10-10'); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(700)
        ok('Call logged' in await toast_text(), 'call logged with follow-up')
        # --- short / damaged delivery quantities
        r = await page.evaluate("async()=>{const d=(await DB.list('dispatches')).find(x=>x.lrNo==='VRL-99812');try{await Svc.updateDispatch(d.id,{shortQty:5});return 'no'}catch(e){return e.message}}")
        ok('note' in r, 'short qty needs an explanatory note')
        r = await page.evaluate("async()=>{const d=(await DB.list('dispatches')).find(x=>x.lrNo==='VRL-99812');try{await Svc.updateDispatch(d.id,{shortQty:100,damagedQty:50,issueNote:'x'});return 'no'}catch(e){return e.message}}")
        ok('cannot exceed' in r, 'short + damaged cannot exceed dispatched qty')
        r = await page.evaluate("async()=>{const d0=(await DB.list('dispatches')).find(x=>x.lrNo==='VRL-99812');await Svc.updateDispatch(d0.id,{shortQty:5,damagedQty:3,issueNote:'2 cartons wet, 5 pcs missing'});const d=await DB.get('dispatches',d0.id);return [d.qty,d.deliveredQty,d.shortQty,d.damagedQty]}")
        ok(r==[120,112,5,3], 'delivered qty derived = dispatched - short - damaged %s'%r)
        r = await page.evaluate("async(bid)=>{const b=await DB.get('batches',bid);try{await Svc.updateBatchSection(b.id,'completion',{completedQty:150,rejectedQty:10});return 'no'}catch(e){return e.message}}", bid)
        ok('short' in r.lower(), 'batch short qty needs a reason: '+r)
        r = await page.evaluate("async(bid)=>{const b=await DB.get('batches',bid);await Svc.updateBatchSection(b.id,'completion',{completedQty:150,rejectedQty:10,shortReason:'Fabric shortage'});await Svc.updateBatchSection(b.id,'production',{delayReason:'Material / fabric shortage'});const x=await DB.get('batches',b.id);return [x.completion.shortQty,x.production.delayReason]}", bid)
        ok(r==[40,'Material / fabric shortage'], 'batch short qty computed + delay reason stored %s'%r)
        # --- call edit / delete
        await page.goto(BASE+'/calls.php?tab=history'); await page.wait_for_selector('[data-cedit]')
        n0 = await page.evaluate("async()=>(await DB.list('calls')).length")
        await page.locator('[data-cedit]').first.click(); m=page.locator('.prod-modal').last
        await m.locator('[data-k=notes]').fill('Edited by test'); await m.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(700)
        ok('Call updated' in await toast_text(), 'call edited')
        ok(await page.evaluate("async()=>(await DB.list('calls')).some(c=>c.notes==='Edited by test'&&c.editedAt)"), 'edit persisted with editedAt stamp')
        await page.locator('[data-cdel]').first.click(); await page.wait_for_timeout(400)
        ok(await page.locator('.prod-modal').count()>0 and 'cannot be undone' in (await page.locator('.prod-modal').last.inner_text()), 'delete asks for confirmation')
        await page.locator('.prod-modal').last.locator('.prod-modal-foot .btn-secondary').first.click(); await page.wait_for_timeout(300)
        ok(await page.evaluate("async()=>(await DB.list('calls')).length")==n0, 'cancelling the confirmation keeps the call')
        await page.locator('[data-cdel]').first.click(); await page.wait_for_timeout(400); await page.locator('.prod-modal').last.locator('.prod-modal-foot .btn-primary').click(); await page.wait_for_timeout(700)
        ok(await page.evaluate("async()=>(await DB.list('calls')).length")==n0-1, 'call deleted after confirmation')
        # --- board shows exactly the four classifications; login has no demo passwords
        await page.goto(BASE+'/calls.php'); await page.wait_for_selector('#board .kanban-col')
        ok(await page.locator('#board .kanban-col').count()==4, 'calls board has exactly 4 classification columns')
        pl = await page.evaluate("Svc.PIPELINE"); ok(pl==['Quotation Status','Future','Current','Not Relevant'], 'classifications %s'%pl)
        cats = await page.evaluate("async()=>(await DB.list('categories')).filter(c=>c.active!==false).map(c=>c.name)")
        ok(not any(c in ('Bed','Pillow') for c in cats), 'active categories are textile-only %s'%cats)
        pg2 = await ctx.new_page(); await pg2.goto(BASE+'/login.php'); await pg2.wait_for_timeout(500)
        ok(await pg2.locator('#demoUsers').count()==0 and 'admin123' not in await pg2.content(), 'login page shows no demo passwords'); await pg2.close()
        # --- backup / restore
        await page.goto(BASE+'/settings.php?tab=backup'); await page.wait_for_timeout(500)
        async with page.expect_download() as dl: await page.click('#bExport')
        path = await (await dl.value).path(); data=json.load(open(path))
        ok(data['app']=='ista-crm' and len(data.get('files',[]))>=2, 'backup JSON with %d records groups and %d files'%(len(data['collections']),len(data.get('files',[]))))
        n_orders = len(data['collections']['orders'])
        await page.evaluate("async()=>{await DB.remove('orders',(await DB.list('orders'))[0].id)}")
        await page.locator('#bImport').set_input_files(path); m=page.locator('.prod-modal').last; await m.locator('.prod-modal-foot .btn-primary').click()
        await page.wait_for_url('**/login.php*', timeout=10000)
        await page.fill('#lu','admin'); await page.fill('#lp','admin123'); await page.click('#loginForm button[type=submit]'); await page.wait_for_url('**/index.php')
        cnt = await page.evaluate("async()=>(await DB.list('orders')).length"); ok(cnt==n_orders, 'restore brought back deleted order (%d orders)'%cnt)
        fc = await page.evaluate("async()=>(await Files.usage()).count"); ok(fc==len(data['files']), 'files restored (%d)'%fc)
        print('JS errors:', errs if errs else 'none')
        await b.close()
asyncio.run(main())
