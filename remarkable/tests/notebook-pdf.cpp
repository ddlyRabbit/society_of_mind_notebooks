// A notebook's PDF: the meeting stands where it was put, the page is cut there and goes on below, every line is there once,
// and nothing empty is added. With a file name it also writes one, to be looked at.
#include <QGuiApplication>
#include <QFileInfo>
#include <QPainter>
#include <QPdfWriter>
#include <QTemporaryDir>
#include <QUrl>
#include <iostream>
#include <cmath>
#include "notebookpdf.h"
#include "pagepaint.h"
#include "wire.h"
#include "workspace.h"
using namespace NotebookPdf;
static QVariantMap meeting(double y,int lines){QStringList words;for(int i=0;i<lines;i++)words<<QString("%1:%2  Mira: line %3 of what was said while the old planks came down one by one near the pier.").arg(i/60).arg(i%60,2,10,QChar('0')).arg(i);
 return {{"y",y},{"name","Meeting"},{"title","Harbour plan"},{"participants","Mira, Sam"},{"when","15 Nov 2023, 03:43 · 1:01"},{"partialAudio",false},{"keyPoints",QStringList{"The pier is safe."}},{"actions",QStringList{"Order ropes."}},{"questions",QStringList{"Who pays?"}},{"transcript",words}};}
#define CHECK(x) if(!(x)){std::cerr<<"line "<<__LINE__<<": " #x "\n";return __LINE__%200+1;}
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);PagePaint::registerFonts();const QSizeF a4(595.28,841.89);const double h=a4.height();const auto none=[](QPainter &){};
 {const auto s=plan({{a4,none,{},1},{a4,none,{},0}});CHECK(s.size()==2&&s[0].cuts.size()==1&&s[0].size==a4&&s[1].size==a4);}
 // A short one: both halves of the page and the card on one sheet. Short enough with any font.
 {auto brief=meeting(.1,0);brief["actions"]=brief["questions"]=QStringList();const auto s=plan({{a4,none,{brief},.9}});CHECK(s.size()==1&&s[0].cuts.size()==2);const auto &l=s[0].lines;CHECK(std::abs(l.first().at-h*.1)<.1&&s[0].cuts[1].at>=l.last().at&&std::abs(s[0].size.height()-(s[0].cuts[1].at+h*.9))<.1);}
 // A long one goes on; the paper below follows its last line; all sheets but the last are as tall as a page.
 for(double y=0;y<1;y+=.09){const auto s=plan({{a4,none,{meeting(y,150)},1}});CHECK(s.size()>5);int said=0;double from=0;for(const auto &x:s){for(const auto &c:x.cuts){CHECK(std::abs(c.from-from)<1e-9);from=c.to;}bool words=x.lines.isEmpty();for(const auto &l:x.lines){said+=l.row.pill;words|=!l.row.words.isEmpty();CHECK(l.at+l.row.h*a4.width()/885<=x.size.height()+.1);}CHECK(words);CHECK(!x.lines.isEmpty()||!x.cuts.isEmpty());}CHECK(said==150&&std::abs(from-1)<1e-9);CHECK(!s.last().cuts.isEmpty()||from==1);}
 // Nothing written below the last meeting: no blank rest. A page with the meeting at its top gives no blank sheet.
 {const auto s=plan({{a4,none,{meeting(0,2)},0}});CHECK(s.size()==1&&s[0].cuts.isEmpty()&&s[0].size.height()<h);}
 // Through the app: ink above and below, a meeting in between, and the empty page the meeting was made with left out.
 QTemporaryDir tmp;Workspace w(tmp.path());w.create("Harbour works","ruled");const auto page=w.pages()[0].toMap()["id"].toString();
 for(double y:{.2,.8}){QVariantList points;for(int i=0;i<30;i++)points<<QVariantMap{{"x",.1+i*.02},{"y",y+.01*std::sin(i/3.)},{"pressure",.6}};CHECK(w.addStroke(page,{{"tool","pen"},{"color",y<.5?"#c00000":"#0000c0"},{"width",.006},{"points",points}}));}
 w.addMeeting(page);CHECK(w.pages().size()>=3);const auto name=argc>1?QString::fromLocal8Bit(argv[1]):tmp.filePath("out.pdf");QFile::remove(name);w.exportPdf(QUrl::fromLocalFile(name));CHECK(QFileInfo(name).size()>1000);
 if(argc>2){QPdfWriter pdf(QString::fromLocal8Bit(argv[2]));pdf.setResolution(72);const auto paint=[&](QPainter &p){PagePaint::paper(p,a4,"ruled",{});QVariantList points;p.setPen(QPen(Qt::red,2));p.drawLine(60,200,400,210);p.setPen(QPen(Qt::blue,2));p.drawLine(60,700,400,710);};write(pdf,{{a4,paint,{meeting(.4,60)},.9},{a4,paint,{},1}});}
 std::cout<<"PASS a notebook's PDF looks like the notebook\n";return 0;
}
