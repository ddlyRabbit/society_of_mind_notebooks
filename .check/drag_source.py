# A small window to drag files out of, as a file manager does. argv: x y file...
import sys,gi
gi.require_version('Gtk','3.0');from gi.repository import Gtk,Gdk,GLib
from pathlib import Path
x,y,*files=sys.argv[1:]
w=Gtk.Window(title='files',type=Gtk.WindowType.POPUP);w.set_default_size(90,60);w.move(int(x),int(y))
b=Gtk.EventBox();b.add(Gtk.Label(label='FILES'));w.add(b)
b.drag_source_set(Gdk.ModifierType.BUTTON1_MASK,[Gtk.TargetEntry.new('text/uri-list',0,0)],Gdk.DragAction.COPY)
b.connect('drag-data-get',lambda _w,_c,data,_i,_t:data.set_uris([Path(f).resolve().as_uri() for f in files]))
b.connect('drag-end',lambda *_:print('end',flush=True));b.connect('drag-failed',lambda _w,_c,r:print('refused',flush=True) and False)
w.show_all();w.set_keep_above(True);print('up',flush=True);GLib.timeout_add_seconds(240,Gtk.main_quit);Gtk.main()
