#pragma once
#include <QQuickPaintedItem>
#include <QVariantList>
#include <QTabletEvent>
#include <QMouseEvent>
#include <QImage>
#include <memory>
#include "graphite.h"
class InkCanvas:public QQuickPaintedItem{
 Q_OBJECT
 Q_PROPERTY(QVariantList strokes READ strokes WRITE setStrokes NOTIFY strokesChanged)
 Q_PROPERTY(QVariantList objects READ objects WRITE setObjects NOTIFY objectsChanged)
 Q_PROPERTY(QImage backgroundImage READ backgroundImage WRITE setBackgroundImage NOTIFY backgroundChanged)
 Q_PROPERTY(QString tool MEMBER tool_ NOTIFY toolChanged)
 Q_PROPERTY(QColor color MEMBER color_ NOTIFY colorChanged)
 Q_PROPERTY(QVariantMap paperMeta MEMBER paperMeta_ NOTIFY paperChanged)
 Q_PROPERTY(QString paper MEMBER paper_ NOTIFY paperChanged)
 Q_PROPERTY(bool mouseDrawing MEMBER mouseDrawing_ NOTIFY mouseDrawingChanged)
 Q_PROPERTY(bool rawInput MEMBER rawInput_ NOTIFY rawInputChanged)
 Q_PROPERTY(bool editable MEMBER editable_ NOTIFY editableChanged)
 Q_PROPERTY(double widthFactor MEMBER widthFactor_ NOTIFY widthFactorChanged)
 Q_PROPERTY(double paperWidth MEMBER paperWidth_ NOTIFY paperChanged)
 Q_PROPERTY(double paperHeight MEMBER paperHeight_ NOTIFY paperChanged)
public:
 explicit InkCanvas(QQuickItem *parent=nullptr);
 QVariantList strokes()const{return strokes_;} void setStrokes(const QVariantList &s);
 QVariantList objects()const{return objects_;} void setObjects(const QVariantList &s);
 QImage backgroundImage()const{return background_;} void setBackgroundImage(const QImage &s);
 Q_INVOKABLE void appendStroke(const QVariantMap &stroke);
 Q_INVOKABLE void beginStylus(QPointF point,qreal pressure,qreal tilt=0);
 Q_INVOKABLE void moveStylus(QPointF point,qreal pressure,qreal tilt=0);
 Q_INVOKABLE void endStylus();
 Q_INVOKABLE void cancelStylus();
 void paint(QPainter *)override;
signals:
 void strokesChanged();void objectsChanged();void backgroundChanged();void toolChanged();void colorChanged();void paperChanged();void mouseDrawingChanged();void rawInputChanged();void editableChanged();void widthFactorChanged();
 void strokeFinished(const QVariantMap &stroke);void erasureFinished(const QStringList &ids);
protected:
 bool event(QEvent *)override;
 void mousePressEvent(QMouseEvent *)override;void mouseMoveEvent(QMouseEvent *)override;void mouseReleaseEvent(QMouseEvent *)override;
private:
 QVariantList strokes_,pending_,objects_; QImage background_,settled_,preview_; QRect previewBounds_; QSize previewPixels_; int cachedStrokeCount_=0; QVariantMap paperMeta_; bool cacheDirty_=true,previewFallback_=false;QString tool_="pen",paper_="ruled";QColor color_="#000000";
 QString activeTool_; QColor activeColor_; double activeWidth_=0,widthFactor_=1;
 bool mouseDrawing_=false,rawInput_=false,editable_=true,active_=false,tablet_=false;double paperWidth_=595.28,paperHeight_=841.89;
 QStringList erased_;
 void start(QPointF,double,bool,double tilt=0);void sample(QPointF,double,bool,double tilt=0);void finish();
 QSize rasterSize() const;
 std::unique_ptr<Graphite::Line> pencil_; // the pencil line being drawn, which keeps what it has
 QRect stampPreview(const QVariantMap &point,const QVariantMap *previous,const QSize &size);
 QRect previewDamage()const;
 void clearPreview();
};
