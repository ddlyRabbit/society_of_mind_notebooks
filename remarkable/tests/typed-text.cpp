// A typed note keeps every line where it can be read: on the page, over pages, and in the PDF.
// typed-text-test <web/fonts> [folder to save the pages in]
#include "pagepaint.h"
#include "workspace.h"
#include <QGuiApplication>
#include <QDir>
#include <QFile>
#include <QFontDatabase>
#include <QImage>
#include <QPainter>
#include <QPdfWriter>
#include <QRegularExpression>
#include <QTemporaryDir>
#include <QUrl>
#include <fpdf_text.h>
#include <fpdfview.h>
#include <iostream>
#include <stdexcept>
static void need(bool ok,const QString &what){if(!ok)throw std::runtime_error(what.toStdString());}
static QString id(const Workspace &w,int page){return w.pages().value(page).toMap()["id"].toString();}
/** Rows of ink on a page, as painted for a screen that wide. */
static int rows(const Workspace &w,int page,int width,const QString &keep={}){
 QImage image(width,qRound(width*841.89/595.28),QImage::Format_RGB32);image.fill(Qt::white);QPainter p(&image);PagePaint::objects(p,image.size(),w.pageObjects(id(w,page)));p.end();if(!keep.isEmpty())image.save(keep);
 int out=0;bool inside=false;for(int y=0;y<image.height();y++){bool ink=false;for(int x=0;x<image.width()&&!ink;x++)ink=qGray(image.pixel(x,y))<140;out+=ink&&!inside;inside=ink;}return out;
}
static QString said(Workspace &w,const QString &file){
 QFile::remove(file);w.exportPdf(QUrl::fromLocalFile(file));QString out;auto *doc=FPDF_LoadDocument(file.toLocal8Bit(),nullptr);need(doc,"the PDF opens: "+w.error());w.clearError();
 for(int i=0;i<FPDF_GetPageCount(doc);i++){auto *page=FPDF_LoadPage(doc,i);auto *text=FPDFText_LoadPage(page);const int n=FPDFText_CountChars(text);QList<ushort> buffer(n+1);FPDFText_GetText(text,0,n,buffer.data());out+=QString::fromUtf16(reinterpret_cast<const char16_t*>(buffer.data()))+"\n";FPDFText_ClosePage(text);FPDF_ClosePage(page);}
 FPDF_CloseDocument(doc);return out;
}
/** Every one of them once, and in order. */
static void all(const QString &text,int count,const QString &what){
 static const QRegularExpression mark("L(\\d+)e");QList<int> found;for(auto it=mark.globalMatch(text);it.hasNext();)found.append(it.next().captured(1).toInt());
 need(found.size()==count,what+": "+QString::number(found.size())+" of "+QString::number(count));for(int i=0;i<count;i++)need(found[i]==i,what+": order at "+QString::number(i));
}
static QString lines(int count,const QString &before={}){QStringList out;for(int i=0;i<count;i++)out.append(before+"L"+QString::number(i)+"e stays");return out.join("\n");}
static QString kept(const Workspace &w){QString out;for(const auto &p:w.pages())for(const auto &o:w.pageObjects(p.toMap()["id"].toString()))out+=o.toMap()["text"].toString()+"\n";return out;}
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);if(argc<2)return 2;const QDir fonts(QString::fromLocal8Bit(argv[1]));for(const auto &name:fonts.entryList({"*.ttf"},QDir::Files))QFontDatabase::addApplicationFont(fonts.filePath(name));
 FPDF_InitLibrary();const QString look=argc>2?QString::fromLocal8Bit(argv[2])+"/":QString();const auto file=[&](const char *name){return look.isEmpty()?QString():look+name;};
 try{
  QTemporaryDir t;const auto root=t.path()+"/local",pdf=t.path()+"/out.pdf";Workspace w(root);
  // Longer than a quarter of a page, which was all a note had.
  w.create("Fits","ruled");need(w.addTyped(id(w,0),lines(40))==id(w,0),"on its page");
  all(kept(w),40,"kept");all(said(w,pdf),40,"in the PDF");for(int width:{595,1404,1872})need(rows(w,0,width,width==1404?file("typed-fits.png"):QString())==40,"on a screen of "+QString::number(width)+": "+QString::number(rows(w,0,width)));
  {const auto o=w.pageObjects(id(w,0))[0].toMap();need(o["h"].toDouble()>.6&&o["h"].toDouble()<.9,"as tall as its words");w.addTyped(id(w,0),"After it");const auto next=w.pageObjects(id(w,0));need(next.size()==2&&next[1].toMap()["y"].toDouble()>=o["y"].toDouble()+o["h"].toDouble(),"the next one stands below it");}
  // Longer than a page, and than two.
  w.create("Long","ruled");const int before=w.pages().size();need(w.addTyped(id(w,0),lines(200))==id(w,0)&&w.error().isEmpty(),"a long one starts here");need(w.pages().size()>before,"pages are added");
  all(kept(w),200,"a long one kept");all(said(w,pdf),200,"a long one in the PDF");int seen=0;for(int i=0;i<w.pages().size();i++)seen+=rows(w,i,1404,file(("typed-long-"+std::to_string(i+1)+".png").c_str()));need(seen==200,"a long one on the screen: "+QString::number(seen));
  // One paragraph, divided between words.
  w.create("Paragraph","blank");w.addTyped(id(w,0),lines(1500).replace('\n',' '));all(kept(w),1500,"a paragraph kept");all(said(w,pdf),1500,"a paragraph in the PDF");
  // Marks survive the page: a list item moves whole, bold words are closed and opened again.
  w.create("Marks","blank");w.addTyped(id(w,0),"# Heading\n"+lines(90,"- [ ] ")+"\n");all(kept(w),90,"to-dos kept");all(said(w,pdf),90,"to-dos in the PDF");{const auto o=w.pageObjects(id(w,1))[0].toMap();need(o["text"].toString().startsWith("- [ ] L"),"a whole item goes on");}
  w.create("Bold","blank");w.addTyped(id(w,0),"**"+lines(1200).replace('\n',' ')+"**");all(said(w,pdf),1200,"bold in the PDF");for(int i=0;i<2;i++){const auto text=w.pageObjects(id(w,i))[0].toMap()["text"].toString();need(text.startsWith("**")&&text.endsWith("**")&&text.count("**")==2,"bold on both pages");}
  // Made longer later. What already went on to the next page stays behind it.
  w.create("Edited","grid");w.addTyped(id(w,0),"Short");auto first=w.pageObjects(id(w,0))[0].toMap();need(first["h"].toDouble()<.05,"a short one is short");w.editTyped(first["id"].toString(),lines(100),"Short");all(said(w,pdf),100,"edited");const int pages=w.pages().size();
  first=w.pageObjects(id(w,0))[0].toMap();w.editTyped(first["id"].toString(),"Begin\n"+first["text"].toString(),first["text"].toString());all(kept(w),100,"edited again");all(said(w,pdf),100,"edited again, in the PDF");need(w.pages().size()==pages&&w.pageObjects(id(w,1)).size()==1,"on the same note");
  // Handwriting on the next page is not written over.
  w.create("Ink","ruled");w.addStroke(id(w,1),{{"tool","pen"},{"color","#202020"},{"width",.003},{"points",QVariantList{QVariantMap{{"x",.2},{"y",.1},{"pressure",.6}},QVariantMap{{"x",.6},{"y",.1},{"pressure",.6}}}}});const auto ink=id(w,1);w.addTyped(id(w,0),lines(100));need(w.pageObjects(ink).isEmpty()&&w.strokes(ink).size()==1&&id(w,2)==ink,"a page in between");all(said(w,pdf),100,"around the ink");
  // Any font of the other apps, in a box they measured: nothing falls off its end.
  for(const auto &face:{"calibri","handwriting","courierprime","patrickhand","dancing","nunito","poppins","oswald","lora","playfair","robotoslab"}){QVariantMap o{{"id","a"},{"kind","text"},{"x",.09},{"y",.05},{"w",.82},{"h",(30*1.35+.44)*.0165*595.28/841.89},{"text",lines(30)},{"color","#000000"},{"fontSize",.0165},{"fontFamily",face},{"align","left"}};
   QImage image(1404,1986,QImage::Format_RGB32);image.fill(Qt::white);QPainter p(&image);PagePaint::objects(p,image.size(),{o});p.end();int last=0;for(int y=0;y<image.height();y++)for(int x=0;x<image.width();x++)if(qGray(image.pixel(x,y))<140)last=y;const double foot=.05*1986+29*1.35*.0165*1404;need(last>foot,QString(face)+" shows its last line");}
  // And after a restart.
  {const auto doc=w.active();w.open("");w.reload();w.open(doc);all(kept(w),100,"after a restart");}
  // While a note was open here, another device changed it. Only what was typed is saved, onto the newest words.
  {w.create("Two sides","ruled");const auto page=id(w,0);const auto start=[&](const QString &text){w.addTyped(page,text);return w.pageObjects(page).last().toMap()["id"].toString();};const auto now=[&](const QString &note){for(const auto &o:w.pageObjects(page))if(o.toMap()["id"]==note)return o.toMap()["text"].toString();return QString("gone");};
   const QString was="Buy planks and nails.\nCall Mira.";
   auto note=start(was);w.editTyped(note,was+" At noon.",was);w.editTyped(note,was,was);need(now(note)==was+" At noon.","a note that was only looked at stays as it is: "+now(note));
   w.editTyped(note,"Buy planks and screws.\nCall Mira.",was);need(now(note)=="Buy planks and screws.\nCall Mira. At noon."&&w.error().isEmpty(),"both changes: "+now(note));
   note=start(was);w.editTyped(note,"Buy planks and glue.\nCall Mira.",was);w.editTyped(note,"Buy planks and screws.\nCall Mira.",was);need(now(note).contains("glue")&&now(note).contains("screws")&&w.error().contains("Both versions are kept"),"both on the same spot: "+now(note)+" / "+w.error());w.clearError();
   const auto han=QString::fromUtf8("今日は晴れです"),rain=QString::fromUtf8("今日は雨です"),more=QString::fromUtf8("今日は晴れです。散歩");note=start(han);w.editTyped(note,more,han);w.editTyped(note,rain,han);need(now(note).contains(QString::fromUtf8("雨"))&&now(note).contains(QString::fromUtf8("散歩")),"words without spaces: "+now(note));
   const int before=w.pageObjects(page).size();w.editTyped("not-there-any-more","Typed after it was deleted","Old",page);need(w.pageObjects(page).size()==before+1&&w.pageObjects(page).last().toMap()["text"]=="Typed after it was deleted","kept as a note of its own");}
  // A PDF gets no pages of ours. The words are kept, and the tablet says that they do not all show.
  {const auto source=t.path()+"/paper.pdf";{QPdfWriter writer(source);QPainter p(&writer);p.drawText(100,100,"Paper");}w.open("");w.importPdf(QUrl::fromLocalFile(source));need(w.isPdf()&&w.pages().size()==1,"a PDF: "+w.error());w.clearError();w.addTyped(id(w,0),lines(100));all(kept(w),100,"on a PDF");need(w.pages().size()==1&&w.error().contains("longer than the page"),"told on a PDF");}
  std::cout<<"Typed notes keep every line on the page, over pages and in the PDF\n";return 0;
 }catch(const std::exception &e){std::cerr<<"typed text: "<<e.what()<<"\n";return 1;}
}
