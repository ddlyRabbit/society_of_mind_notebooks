#include "notebookpdf.h"
#include <QPainter>
#include <QPainterPath>
#include <QPageLayout>
#include <QPageSize>
#include <QPdfWriter>
#include <QTextLayout>
#include <QTextOption>
#include <algorithm>
#include <stdexcept>
namespace NotebookPdf{
namespace {
// The measures of the other apps, for a page 885 wide.
constexpr double Wide=885,Left=55,Card=775,In=78,Inner=729,Top=24,Bottom=20,Room=230;constexpr int MostSheets=2000;
enum Box{Head,When,Points,Actions,Questions};
const QString Ink="#1c1e2a",Muted="#5d5e68",Deep="#3e3475",WarmInk="#7e4220";
QFont face(int size,bool bold){QFont f("Carlito");f.setPixelSize(size);f.setBold(bold);return f;}
QStringList wrap(const QString &text,int size,bool bold,double width){
 QStringList out;for(const auto &part:text.split('\n')){
  QTextLayout layout(part,face(size,bold));QTextOption option;option.setWrapMode(QTextOption::WrapAtWordBoundaryOrAnywhere);layout.setTextOption(option);layout.beginLayout();const auto before=out.size();
  for(;;){auto line=layout.createLine();if(!line.isValid())break;line.setLineWidth(width);out.append(part.mid(line.textStart(),line.textLength()).trimmed());}
  layout.endLayout();if(out.size()==before)out.append(QString());
 }return out;
}
}
QList<Row> rows(const QVariantMap &m){
 QList<Row> out;const auto gap=[&](double h,bool inside=true){Row r;r.h=h;r.inside=inside;r.space=true;out.append(r);};
 const auto put=[&](const QString &text,double h,double x,int size,bool bold,const QString &color,int box=-1,bool keep=false){Row r;r.h=h;r.box=box;r.keep=keep;r.words={{x,h/2+size*.34,size,bold,color,text}};out.append(r);};
 const auto foot=[&](double h,int box){out.last().keep=true;Row r;r.h=h;r.box=box;out.append(r);};
 gap(20,false);{Row r;r.h=14;r.box=Head;r.keep=true;out.append(r);}
 const auto name=m["name"].toString(),title=m["title"].toString(),people=m["participants"].toString(),when=m["when"].toString();
 if(!name.isEmpty()&&name!=title)for(const auto &l:wrap(name,16,true,Inner))put(l,24,In,16,true,Deep,Head,true);
 for(const auto &l:wrap(title,24,true,Inner))put(l,32,In,24,true,Ink,Head,true);
 if(!people.isEmpty())for(const auto &l:wrap(people,17,false,Inner))put(l,25,In,17,false,Ink,Head,true);
 foot(14,Head);out.last().keep=true;gap(16);
 if(!when.isEmpty()){put(when,46,In+21,15,false,Ink,When);gap(12);}
 const auto heading=[&](const QString &text){put(text,46,In,18,true,Ink,-1,true);out.last().rule=true;};
 bool summary=false;for(const auto &k:{"keyPoints","actions","questions"})summary|=!m[k].toStringList().isEmpty();
 if(summary){heading("Summary");if(m["partialAudio"].toBool()){put("Part of this recording is missing.",24,In,15,false,Muted);gap(4);}}
 struct Part{const char *key;QString head;int box;QString color;};
 for(const auto &part:{Part{"keyPoints","Key points",Points,Deep},Part{"actions","Action items",Actions,WarmInk},Part{"questions","Open questions",Questions,Deep}}){
  const auto list=m[part.key].toStringList();if(list.isEmpty())continue;put(part.head,36,In+16,16,true,part.color,part.box,true);
  for(const auto &item:list){bool first=true;for(const auto &l:wrap(item,16,false,Inner-54)){put(l,25,In+36,16,false,Ink,part.box);out.last().dot=first;first=false;}}
  foot(12,part.box);gap(10);
 }
 const auto spoken=m["transcript"].toStringList();
 if(!spoken.isEmpty()){heading("Transcript");bool any=false;
  for(const auto &row:spoken){const int cut=row.indexOf("  ");const auto time=cut>0?row.left(cut):QString(),text=cut>0?row.mid(cut+2):row;bool first=true;
   for(const auto &l:wrap(text,16,false,Inner-74)){put(l,first?32:24,In+74,16,false,Ink);if(first){auto &r=out.last();r.rule=any;r.pill=!time.isEmpty();if(r.pill)r.words.append({In+31,r.h/2+4.4,13,true,Deep,time});}first=false;}
   gap(7);any=true;}
 }
 // The foot of the card stays with its last line.
 for(int i=out.size()-1;i>=0;i--){out[i].keep=true;if(!out[i].words.isEmpty())break;}
 Row end;end.h=12;out.append(end);gap(20,false);return out;
}
QList<Sheet> plan(const QList<Page> &pages){
 QList<Sheet> out;int meeting=0;
 for(int n=0;n<pages.size();n++){
  const auto &page=pages[n];const double w=page.size.width(),h=page.size.height(),k=w/Wide;double at=0,from=0;
  const auto open=[&]{if(out.size()>=MostSheets)throw std::runtime_error("Meeting export exceeds tablet page limit");out.append({QSizeF(w,h),{},{}});at=0;};
  const auto close=[&](bool full){out.last().size.setHeight(std::max(full?h:at,72.));};
  const auto paper=[&](double to){const double tall=h*(to-from);if(tall<.01)return;if(at>0&&at+tall>h*1.5){close(false);open();}out.last().cuts.append({n,from,to,at});at+=tall;from=to;};
  auto list=page.meetings;std::stable_sort(list.begin(),list.end(),[](const QVariant &a,const QVariant &b){return a.toMap()["y"].toDouble()<b.toMap()["y"].toDouble();});open();
  for(const auto &v:list){
   const auto m=v.toMap();paper(std::clamp(m["y"].toDouble(),from,1.));const auto lines=rows(m);
   if(at>0&&h-at<Room*k){close(false);open();}
   for(int i=0;i<lines.size();i++){
    const auto &row=lines[i];if(row.space&&at<=Top*k+.01&&out.last().lines.isEmpty()&&out.last().cuts.isEmpty()&&i)continue;
    double need=row.h;for(int j=i;lines[j].keep&&j+1<lines.size();j++)need+=lines[j+1].h;
    if(row.inside&&!row.space&&at+(need+Bottom)*k>h&&at>Top*k+.01){close(true);open();at=Top*k;}
    out.last().lines.append({row,at,meeting});at+=row.h*k;
   }
   meeting++;
  }
  // Below the last meeting, paper nobody wrote on is no page of its own at the end.
  if(from<1&&!(n+1==pages.size()&&!list.isEmpty()&&page.lowest<=from))paper(1);
  close(false);
 }
 return out;
}
void write(QPdfWriter &writer,const QList<Page> &pages){
 const auto sheets=plan(pages);if(sheets.isEmpty())throw std::runtime_error("Notebook has no visible pages");
 const auto setSize=[&](QSizeF size){if(!writer.setPageLayout(QPageLayout(QPageSize(size,QPageSize::Point,QString(),QPageSize::ExactMatch),QPageLayout::Portrait,QMarginsF(0,0,0,0),QPageLayout::Point)))throw std::runtime_error("Invalid notebook page size");};
 setSize(sheets.first().size);QPainter p(&writer);if(!p.isActive())throw std::runtime_error("Cannot write PDF");
 const auto box=[&](QRectF r,double radius,const QString &fill,const QString &edge){p.setBrush(fill.isEmpty()?QBrush(Qt::NoBrush):QBrush(QColor(fill)));p.setPen(edge.isEmpty()?QPen(Qt::NoPen):QPen(QColor(edge),1.4));p.drawRoundedRect(r,radius,radius);};
 for(int n=0;n<sheets.size();n++){
  const auto &s=sheets[n];if(n){setSize(s.size);if(!writer.newPage())throw std::runtime_error("Cannot create next export page");}
  p.fillRect(QRectF(QPointF(0,0),s.size),QColor("#fffdf8"));
  for(const auto &c:s.cuts){const auto &page=pages[c.page];const double h=page.size.height();p.save();if(c.from>0||c.to<1||s.size!=page.size)p.setClipRect(QRectF(0,c.at,page.size.width(),h*(c.to-c.from)));p.translate(0,c.at-c.from*h);page.paint(p);p.restore();}
  if(s.lines.isEmpty())continue;
  const double k=s.size.width()/Wide;p.save();p.scale(k,k);
  // The card first, then the tinted parts, then the words.
  for(int i=0;i<s.lines.size();){int j=i;double a=-1,b=0;for(;j<s.lines.size()&&s.lines[j].meeting==s.lines[i].meeting;j++)if(s.lines[j].row.inside){if(a<0)a=s.lines[j].at/k;b=s.lines[j].at/k+s.lines[j].row.h;}if(a>=0)box({Left,a,Card,b-a},18,"#ffffff","#c8c1dd");i=j;}
  for(int i=0;i<s.lines.size();){const int kind=s.lines[i].row.box;int j=i;while(j<s.lines.size()&&s.lines[j].row.box==kind&&s.lines[j].meeting==s.lines[i].meeting)j++;
   if(kind>=0){const double a=s.lines[i].at/k,b=s.lines[j-1].at/k+s.lines[j-1].row.h;if(kind==Head)box({Left,a,Card,b-a},18,"#e9e4f4","#c8c1dd");else box({In,a,Inner,b-a},13,kind==Actions?"#faecde":kind==Questions?"#ffffff":"#efeaf6",kind==Questions?"#c8c1dd":"");}i=j;}
  for(const auto &line:s.lines){const double y=line.at/k;const auto &r=line.row;
   if(r.rule){p.setPen(QPen(QColor("#dad4e8"),1));p.drawLine(QPointF(In,y),QPointF(In+Inner,y));}
   if(r.pill)box({In,y+r.h/2-11,62,22},11,"#efeaf6","");if(r.dot){p.setPen(Qt::NoPen);p.setBrush(QColor(r.box==Actions?WarmInk:Deep));p.drawEllipse(QPointF(In+22,y+r.h/2),2.8,2.8);}
   for(const auto &word:r.words){p.setFont(face(word.size,word.bold));p.setPen(QColor(word.color));double x=word.x;if(r.pill&&word.size==13)x-=QFontMetricsF(p.font(),&writer).horizontalAdvance(word.text)/2;p.drawText(QPointF(x,y+word.y),word.text);}}
  p.restore();
 }
 p.end();
}
}
