"""Steps every browser test shares: a returning person, and the everyday clicks.

The first start asks for a language and the first notebook starts the tour. Both
have their own test (tour-ui.py), so the others begin after them.
"""
RETURNING = "if(location.protocol.startsWith('http')){globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');}"
READY = "document.querySelector('#pageFrame')?.dataset.pageReady==='true'"
INK = "(()=>{const c=document.querySelector('#baseInkCanvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)})()"


def returning(context):
    context.add_init_script(RETURNING)
    return context


def page_ready(page):
    page.locator('#inkCanvas').wait_for()
    page.wait_for_function(READY)


def new_notebook(page, name=None):
    """One click makes a notebook; its name is typed at the top of the page."""
    page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
    open_library(page)
    page.locator('#newNotebook').click()
    page.locator('#docName').wait_for()
    page_ready(page)
    if name:
        page.locator('#docName').fill(name)
        page.locator('#docName').press('Enter')
        page.locator('#documents .document', has_text=name).first.wait_for(state='attached')


def open_library(page):
    back = page.locator('#accountClose,#library.in-accounts #accountsMenu')
    if back.is_visible():
        back.click()
    if not page.locator('#newNotebook').is_visible() or not page.locator('#library').evaluate(
            "e=>{const r=e.getBoundingClientRect();return r.right>40&&r.left>=0}"):
        page.locator('#libraryToggle').click()
        page.wait_for_timeout(350)


def open_account(page):
    """Trash, export, sign-in and the rest sit behind the account button where available."""
    if page.locator('#accountView,#library.in-accounts').is_visible():
        return
    open_library(page)
    if page.locator('#accountButton,#accountsMenu').count():
        page.locator('#accountButton,#accountsMenu').click()


def tab(page, name):
    """Tools live in three tabs: draw, insert and page."""
    button = page.locator(f'.bar-tabs [data-show={name}]')
    if button.is_visible():
        button.click()


def save_pdf(page):
    tab(page, 'page')
    page.locator('#exportPDF').click()
    with page.expect_download(timeout=120000) as dl:
        page.get_by_role('button', name='Save PDF', exact=True).click()
    output = dl.value.path()
    assert open(output, 'rb').read(5) == b'%PDF-'
    return output
