#include "inkcanvas.h"
#include "pagepaint.h"
#include <QPainter>
#include <QPainterPath>
#include <QtMath>
#include <algorithm>
InkCanvas::InkCanvas(QQuickItem *p):QQuickPaintedItem(p){
 setAcceptedMouseButtons(Qt::LeftButton);setAcceptTouchEvents(false);setAntialiasing(true);
 connect(this,&InkCanvas::paperChanged,this,[this]{cacheDirty_=true;update();});connect(this,&InkCanvas::strokesChanged,this,[this]{cacheDirty_=true;update();});
}
void InkCanvas::setStrokes(const QVariantList &s){strokes_=s;emit strokesChanged();}
void InkCanvas::setObjects(const QVariantList &s){objects_=s;cacheDirty_=true;emit objectsChanged();update();}
void InkCanvas::setBackgroundImage(const QImage &s){background_=s;cacheDirty_=true;emit backgroundChanged();update();}
void InkCanvas::beginStylus(QPointF p,qreal pressure){if(!active_)start(p,pressure,true);}
void InkCanvas::moveStylus(QPointF p,qreal pressure){if(active_&&tablet_)sample(p,pressure,true);}
void InkCanvas::endStylus(){if(active_&&tablet_)finish();}
void InkCanvas::cancelStylus(){active_=false;pending_.clear();erased_.clear();cacheDirty_=true;update();}
void InkCanvas::drawStroke(QPainter *p,const QVariantMap &s){PagePaint::stroke(*p,QSizeF(width(),height()),s);}
void InkCanvas::paint(QPainter *p){
 // Retain a raster of settled content. A pen move redraws only that cached
 // page plus the current stroke, not thousands of previous paths.
 QSize pixels(qMax(1,int(width())),qMax(1,int(height())));
 if(qint64(pixels.width())*pixels.height()>8000000)pixels.scale(2800,2800,Qt::KeepAspectRatio);
 if(cacheDirty_||settled_.size()!=pixels){
  settled_=QImage(pixels,QImage::Format_RGB32);settled_.fill(Qt::white);
  QPainter c(&settled_);c.setRenderHint(QPainter::Antialiasing);QSizeF dim(pixels);
  if(background_.isNull())PagePaint::paper(c,dim,paper_,paperMeta_);else c.drawImage(QRectF(QPointF(0,0),dim),background_);
  PagePaint::objects(c,dim,objects_);
  for(auto v:strokes_)if(!erased_.contains(v.toMap()["id"].toString()))PagePaint::stroke(c,dim,v.toMap());
  c.end();cacheDirty_=false;
 }
 p->drawImage(boundingRect(),settled_);
 if(active_&&!pending_.isEmpty()&&tool_!="erase")drawStroke(p,{{"tool",tool_},{"color",color_.name()},{"width",tool_=="highlighter"?14./qMin(paperWidth_,paperHeight_):1.8*1.6/1.5/qMin(paperWidth_,paperHeight_)},{"points",pending_}});
}
void InkCanvas::start(QPointF p,double pressure,bool stylus){if(!editable_||width()<=0||height()<=0)return;active_=true;tablet_=stylus;pending_.clear();erased_.clear();sample(p,pressure,stylus);}
void InkCanvas::sample(QPointF p,double pressure,bool stylus){
 if(!active_)return;double x=qBound(0.,p.x()/width(),1.),y=qBound(0.,p.y()/height(),1.);
 if(tool_=="erase"){
  const auto distance=[&](QPointF a,QPointF b){QPointF ab=b-a,ap=p-a;double den=QPointF::dotProduct(ab,ab),t=den?qBound(0.,QPointF::dotProduct(ap,ab)/den,1.):0.;auto d=p-(a+t*ab);return std::hypot(d.x(),d.y());};
  for(auto v:strokes_){auto s=v.toMap();auto id=s["id"].toString();if(erased_.contains(id))continue;auto points=s["points"].toList();QPointF prev;for(int i=0;i<points.size();i++){auto m=points[i].toMap();QPointF cur(m["x"].toDouble()*width(),m["y"].toDouble()*height());if(distance(i?prev:cur,cur)<qMax(10.,width()*.012)){erased_.append(id);cacheDirty_=true;break;}prev=cur;}}
 }else if(pending_.size()<250000){double stored=stylus?(.4+1.2*qBound(0.,pressure,1.))/1.6:1./1.6;pending_.append(QVariantMap{{"x",x},{"y",y},{"pressure",stored}});}
 update();
}
void InkCanvas::finish(){
 if(!active_)return;active_=false;
 if(tool_=="erase"){if(!erased_.isEmpty())emit erasureFinished(erased_);}
 else if(!pending_.isEmpty())emit strokeFinished({{"tool",tool_},{"color",color_.name()},{"width",tool_=="highlighter"?14./qMin(paperWidth_,paperHeight_):1.8*1.6/1.5/qMin(paperWidth_,paperHeight_)},{"points",pending_}});
 pending_.clear();erased_.clear();cacheDirty_=true;update();
}
bool InkCanvas::event(QEvent *e){
 if(e->type()==QEvent::TabletPress||e->type()==QEvent::TabletMove||e->type()==QEvent::TabletRelease){
  auto *t=static_cast<QTabletEvent*>(e);
  if(e->type()==QEvent::TabletPress)beginStylus(t->position(),t->pressure());else if(e->type()==QEvent::TabletMove)moveStylus(t->position(),t->pressure());else endStylus();
  e->accept();return true;
 }
 return QQuickPaintedItem::event(e);
}
void InkCanvas::mousePressEvent(QMouseEvent *e){if(!mouseDrawing_||active_&&tablet_){e->ignore();return;}start(e->position(),.5,false);e->accept();}
void InkCanvas::mouseMoveEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}sample(e->position(),.5,false);e->accept();}
void InkCanvas::mouseReleaseEvent(QMouseEvent *e){if(!mouseDrawing_||tablet_){e->ignore();return;}finish();e->accept();}
