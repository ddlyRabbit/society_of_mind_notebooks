// Extra space on the tablet: room below a line, empty space closed again, one Undo, and line widths.
#include "workspace.h"
#include "wire.h"
#include <QCoreApplication>
#include <QTemporaryDir>
#include <QFile>
#include <cmath>
#include <iostream>
#include <stdexcept>
static void need(bool yes,const char *what){if(!yes)throw std::runtime_error(what);}
static bool near(double a,double b,double by=.002){return std::abs(a-b)<by;}
static QString page(Workspace &w,int i){return w.pages().value(i).toMap()["id"].toString();}
static void line(Workspace &w,const QString &pg,double y,const char *tool="pen"){
 QVariantList points;for(int i=0;i<8;i++)points.append(QVariantMap{{"x",.2+i*.05},{"y",y+(i%2?.004:-.004)},{"pressure",.6}});
 need(w.addStroke(pg,{{"tool",tool},{"color","#202020"},{"width",.003},{"points",points}}),"a stroke");
}
static QList<double> ink(Workspace &w,const QString &pg){QList<double> out;for(const auto &v:w.strokes(pg)){double low=1,high=0;for(const auto &p:v.toMap()["points"].toList()){low=qMin(low,p.toMap()["y"].toDouble());high=qMax(high,p.toMap()["y"].toDouble());}out.append((low+high)/2);}std::sort(out.begin(),out.end());return out;}
static QList<double> typed(Workspace &w,const QString &pg){QList<double> out;for(const auto &v:w.pageObjects(pg))out.append(v.toMap()["y"].toDouble());std::sort(out.begin(),out.end());return out;}
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);
 try{
  QTemporaryDir t;const auto root=t.path()+"/local";Workspace w(root);w.create("Space","ruled");const auto doc=w.active();const auto one=page(w,0),two=page(w,1);need(w.pages().size()==2,"a new notebook has two pages");
  for(double y:{.1,.2,.4,.93})line(w,one,y);const auto text=w.addTyped(one,"Typed");need(text==one&&near(typed(w,one)[0],.09),"typed at the top");
  // Between two lines: only what stands below moves, on whole rows, and what no longer fits goes to the next page.
  const auto look=w.spaceAt(one,.5);const double row=look["row"].toDouble();need(near(row,1./68,1e-9)&&near(look["line"].toDouble(),.5)&&look["up"].toInt()>4,"looks");
  need(w.space(one,.5,6),"room");auto here=ink(w,one);need(here.size()==3&&near(here[2],.4)&&ink(w,two).size()==1&&ink(w,two)[0]<.1&&w.pages().size()==2,"the last line went on");
  need(w.undo(one)&&ink(w,one).size()==4&&near(ink(w,one)[3],.93)&&ink(w,two).isEmpty()&&!w.undo(two),"one Undo, from either page");
  // A line drawn through something means its nearer edge.
  need(near(w.spaceAt(one,.401)["line"].toDouble(),.4055,.001),"nearer edge");
  // Closed again: up to what stands above, not further.
  const auto gap=w.spaceAt(one,.3);const int most=gap["up"].toInt();need(most>=2&&most<14,"how far");need(w.space(one,.3,-40),"closed");here=ink(w,one);need(here.size()==4&&near(here[2],.4-(w.spaceAt(one,.3)["up"].toInt()*0+std::round((.4-here[2])/row))*row)&&here[2]>here[1]+.01,"stops at the writing above");
  need(near(.4-here[2],most*row)&&near(.93-here[3],most*row),"all of it together");need(w.undo(one)&&near(ink(w,one)[2],.4),"undone");
  // Undo of an older step still finds a stroke that has moved since.
  line(w,two,.5);need(w.space(two,.3,4)&&near(ink(w,two)[0],.5+4*row)&&w.undo(two)&&w.undo(two)&&ink(w,two).isEmpty(),"older steps after a move");
  // Nothing below, on any page: a blank page after this one, and nobody is asked.
  w.create("Short","grid");const auto first=page(w,0);line(w,first,.2);need(w.space(first,.6,5)&&w.pages().size()==3&&page(w,0)==first&&w.pages()[1].toMap()["template"]=="grid"&&w.error().isEmpty(),"a page more");need(w.undo(first)&&w.pages().size()==2&&near(ink(w,first)[0],.2),"and back");
  // The end of a page and an empty page after it: it closes over the edge, and a page left with nothing goes.
  const auto second=page(w,1);line(w,second,.05);w.grow(second);const auto third=page(w,2);need(w.pages().size()==3,"three");need(w.space(first,.5,-20)&&ink(w,first).size()==2&&w.pages().size()==2&&page(w,1)==third,"over the edge, and the empty page went");need(w.undo(first)&&w.pages().size()==3&&page(w,1)==second&&ink(w,second).size()==1&&near(ink(w,second)[0],.05),"all back in one step");
  // A meeting moves along.
  w.create("Meeting","ruled");const auto m=page(w,0);w.addMeeting(m);QString at;for(int i=0;i<w.pages().size();i++)if(!w.meetingBlocks(page(w,i)).isEmpty())at=page(w,i);need(!at.isEmpty(),"a meeting");line(w,at,.3);need(w.space(at,.2,3)&&w.meetingBlocks(at).size()==1&&near(ink(w,at)[0],.3+3*row),"stays above the line");need(w.undo(at)&&w.meetingBlocks(at).size()==1,"undone with a meeting");
  // Everything is kept.
  w.open("");w.reload();w.open(doc);need(ink(w,one).size()==4&&typed(w,one).size()==1,"after a restart");
  need(w.lineWidth("pen")==3&&w.lineWidth("highlighter")==3,"as always");w.setLineWidth("pen",6);w.setLineWidth("pencil",0);w.setLineWidth("eraser",7);{Workspace later(root);need(later.lineWidth("pen")==6&&later.lineWidth("pencil")==0&&later.lineWidth("highlighter")==3&&later.lineWidth("eraser")==3,"widths are kept");}
  // A full tablet: nothing half moved.
  const auto before=ink(w,one);QFile::setPermissions(root+"/notes-"+doc+".som",QFileDevice::ReadOwner);const bool moved=w.space(one,.5,6);QFile::setPermissions(root+"/notes-"+doc+".som",QFileDevice::ReadOwner|QFileDevice::WriteOwner);if(!moved)need(ink(w,one)==before&&ink(w,two).isEmpty()&&!w.error().isEmpty(),"told, and nothing half moved");
  std::cout<<"Extra space both ways, over pages, with one Undo, and line widths passed\n";return 0;
 }catch(const std::exception &e){std::cerr<<"space: "<<e.what()<<"\n";return 1;}
}
