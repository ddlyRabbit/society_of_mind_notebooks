#include "inkcanvas.h"
#include <QPainter>
#include <QPainterPath>
#include <QtMath>
#include <algorithm>
InkCanvas::InkCanvas(QQuickItem *p):QQuickPaintedItem(p){
 setAcceptedMouseButtons(Qt::LeftButton);setAcceptTouchEvents(false);setAntialiasing(true);
 connect(this,&InkCanvas::paperChanged,this,[this]{update();});connect(this,&InkCanvas::strokesChanged,this,[this]{update();});
}
void InkCanvas::setStrokes(const QVariantList &s){strokes_=s;emit strokesChanged();}
void InkCanvas::drawStroke(QPainter *p,const QVariantMap &s){
 auto pts=s.value("points").toList();if(pts.isEmpty())return;
 auto tool=s.value("tool").toString();auto color=QColor(s.value("color").toString());const double d=qMin(width(),height()),w=s.value("width").toDouble()*d;
 auto pos=[&](QVariant v){auto m=v.toMap();return QPointF(m["x"].toDouble()*width(),m["y"].toDouble()*height());};
 auto pressure=[](QVariant v){return v.toMap()["pressure"].toDouble();};
 p->save();p->setRenderHint(QPainter::Antialiasing);p->setOpacity(tool=="highlighter"?.30:tool=="marker"?.68:tool=="pencil"?.72:1.);
 if(tool=="highlighter"||tool=="marker"){
  QPainterPath path(pos(pts.first()));for(int i=1;i<pts.size();i++)path.lineTo(pos(pts[i]));if(pts.size()==1)path.lineTo(pos(pts.first())+QPointF(.01,0));
  p->setPen(QPen(color,qMax(.5,w),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));p->drawPath(path);
 }else{
  QPainterPath path;path.setFillRule(Qt::WindingFill);QPointF prior;double oldR=0;
  for(int i=0;i<pts.size();i++){auto a=pos(pts[i]);double v=pressure(pts[i]);double n=tool=="ballpoint"?.85+.3*v:tool=="fountain"?.2+1.75*qPow(v,1.15):tool=="pencil"?.45+.8*v:qMax(.2,1.5*v);double r=qMax(.5,w*n)/2;path.addEllipse(a,r,r);
   if(i){auto delta=a-prior;double len=std::hypot(delta.x(),delta.y());if(len>0){QPointF normal(delta.y()/len,-delta.x()/len);QPolygonF poly{prior+normal*oldR,a+normal*r,a-normal*r,prior-normal*oldR};path.addPolygon(poly);path.closeSubpath();}}prior=a;oldR=r;}
  p->fillPath(path,color);
 }
 p->restore();
}
void InkCanvas::paint(QPainter *p){
 p->fillRect(boundingRect(),paper_=="blackboard"?QColor("#27322f"):QColor("#fffdf8"));
 p->setPen(QPen(QColor("#c2c8ce"),1));
 const double step=qMax(8.,width()/48.);
 if(paper_=="ruled"||paper_=="grid")for(double y=step/2;y<height();y+=step)p->drawLine(QPointF(0,y),QPointF(width(),y));
 if(paper_=="grid")for(double x=step/2;x<width();x+=step)p->drawLine(QPointF(x,0),QPointF(x,height()));
 if(paper_=="dot")for(double y=step/2;y<height();y+=step)for(double x=step/2;x<width();x+=step)p->drawPoint(QPointF(x,y));
 for(auto v:strokes_)if(!erased_.contains(v.toMap()["id"].toString()))drawStroke(p,v.toMap());
 if(active_&&!pending_.isEmpty()&&tool_!="erase")drawStroke(p,{{"tool",tool_},{"color",color_.name()},{"width",tool_=="highlighter"?14./qMin(paperWidth_,paperHeight_):1.8*1.6/1.5/qMin(paperWidth_,paperHeight_)},{"points",pending_}});
}
void InkCanvas::start(QPointF p,double pressure,bool stylus){if(!editable_||width()<=0||height()<=0)return;active_=true;tablet_=stylus;pending_.clear();erased_.clear();sample(p,pressure,stylus);}
void InkCanvas::sample(QPointF p,double pressure,bool stylus){
 if(!active_)return;double x=qBound(0.,p.x()/width(),1.),y=qBound(0.,p.y()/height(),1.);
 if(tool_=="erase"){
  const auto distance=[&](QPointF a,QPointF b){QPointF ab=b-a,ap=p-a;double den=QPointF::dotProduct(ab,ab),t=den?qBound(0.,QPointF::dotProduct(ap,ab)/den,1.):0.;auto d=p-(a+t*ab);return std::hypot(d.x(),d.y());};
  for(auto v:strokes_){auto s=v.toMap();auto id=s["id"].toString();if(erased_.contains(id))continue;auto points=s["points"].toList();QPointF prev;for(int i=0;i<points.size();i++){auto m=points[i].toMap();QPointF cur(m["x"].toDouble()*width(),m["y"].toDouble()*height());if(distance(i?prev:cur,cur)<qMax(10.,width()*.012)){erased_.append(id);break;}prev=cur;}}
 }else if(pending_.size()<250000){double stored=stylus?(.4+1.2*qBound(0.,pressure,1.))/1.6:1./1.6;pending_.append(QVariantMap{{"x",x},{"y",y},{"pressure",stored}});}
 update();
}
void InkCanvas::finish(){
 if(!active_)return;active_=false;
 if(tool_=="erase"){if(!erased_.isEmpty())emit erasureFinished(erased_);}
 else if(!pending_.isEmpty())emit strokeFinished({{"tool",tool_},{"color",color_.name()},{"width",tool_=="highlighter"?14./qMin(paperWidth_,paperHeight_):1.8*1.6/1.5/qMin(paperWidth_,paperHeight_)},{"points",pending_}});
 pending_.clear();erased_.clear();update();
}
bool InkCanvas::event(QEvent *e){
 if(e->type()==QEvent::TabletPress||e->type()==QEvent::TabletMove||e->type()==QEvent::TabletRelease){
  auto *t=static_cast<QTabletEvent*>(e);
  if(e->type()==QEvent::TabletPress)start(t->position(),t->pressure(),true);else if(e->type()==QEvent::TabletMove)sample(t->position(),t->pressure(),true);else finish();
  e->accept();return true;
 }
 return QQuickPaintedItem::event(e);
}
void InkCanvas::mousePressEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}start(e->position(),.5,false);e->accept();}
void InkCanvas::mouseMoveEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}sample(e->position(),.5,false);e->accept();}
void InkCanvas::mouseReleaseEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}finish();e->accept();}
