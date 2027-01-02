#pragma once
#include <QObject>
#include <QJsonArray>
#include <QJsonObject>
#include <QVariantList>
#include <QDir>
#include <QSet>
#include <QHash>
#include "reducer.h"
#include "notestore.h"
#include "pdf.h"
#include <QUrl>
#include <memory>
class Workspace : public QObject {
 Q_OBJECT
 Q_PROPERTY(QVariantList documents READ documents NOTIFY changed)
 Q_PROPERTY(QVariantList pages READ pages NOTIFY changed)
 Q_PROPERTY(QVariantList folders READ folders NOTIFY changed)
 Q_PROPERTY(QVariantList trash READ trash NOTIFY changed)
 Q_PROPERTY(QString selectedFolder READ selectedFolder NOTIFY changed)
 Q_PROPERTY(QString searchQuery READ searchQuery NOTIFY changed)
 Q_PROPERTY(bool editable READ editable NOTIFY changed)
 Q_PROPERTY(bool isPdf READ isPdf NOTIFY changed)
 Q_PROPERTY(bool isCourse READ isCourse NOTIFY changed)
 Q_PROPERTY(QString active READ active NOTIFY changed)
 Q_PROPERTY(QString title READ title NOTIFY changed)
 Q_PROPERTY(QString error READ error NOTIFY errorChanged)
public:
 explicit Workspace(const QString &root,QObject *parent=nullptr);
 QVariantList documents() const; QVariantList pages() const; QVariantList folders() const; QVariantList trash() const;
 QString selectedFolder()const{return selectedFolder_;} QString searchQuery()const{return search_;} bool editable()const; bool isPdf()const; bool isCourse()const;
 QString active()const{return active_;} QString title()const; QString error()const{return error_;}
 Q_INVOKABLE void create(const QString &title,const QString &paper);
 Q_INVOKABLE void open(const QString &id);
 Q_INVOKABLE void rename(const QString &title);
 Q_INVOKABLE void grow(const QString &lastId);
 Q_INVOKABLE void changePaper(const QString &page,const QString &paper);
 Q_INVOKABLE QVariantList strokes(const QString &page);
 Q_INVOKABLE bool addStroke(const QString &page,const QVariantMap &stroke);
 Q_INVOKABLE bool erase(const QString &page,const QStringList &ids);
 Q_INVOKABLE bool undo(const QString &page);
 /** Extra space where a finger is held: {line, row, up, edge}, heights as shares of the page. up: how many rows can close. */
 Q_INVOKABLE QVariantMap spaceAt(const QString &page,double y);
 /** Opens that many rows there, or closes them when negative. What follows moves along, over pages too; one Undo. */
 Q_INVOKABLE bool space(const QString &page,double y,int rows);
 /** How thick the pen, the pencil and the marker draw: a step from 0 to 7, 3 as always. Each keeps its own on this tablet. */
 Q_INVOKABLE int lineWidth(const QString &tool)const;
 Q_INVOKABLE void setLineWidth(const QString &tool,int step);
 Q_INVOKABLE void clearError();
 Q_INVOKABLE void selectFolder(const QString &id);
 Q_INVOKABLE void setSearch(const QString &query);
 Q_INVOKABLE void createFolder(const QString &name);
 Q_INVOKABLE void renameFolder(const QString &id,const QString &name);
 /** How many notebooks a folder has, and what deleting it does: they go to Trash, then the folder goes. */
 Q_INVOKABLE int folderSize(const QString &id)const;
 Q_INVOKABLE bool removeFolder(const QString &id);
 Q_INVOKABLE bool unlockFolder(const QString &id,const QString &password);
 Q_INVOKABLE void moveDocuments(const QStringList &docs,const QString &folder);
 Q_INVOKABLE QVariantList pageObjects(const QString &page)const;
 Q_INVOKABLE QVariantList meetingBlocks(const QString &page)const;
 Q_INVOKABLE void addMeeting(const QString &page);
 /** Both answer the page it went to: a full page passes it on to the next one, which is added if there is none. */
 Q_INVOKABLE QString addTyped(const QString &page,const QString &text);
 /** was: the words the note was opened with. It may be newer by now, so only what was typed is changed. When it is gone, the
  * typed words become a note of their own on that page, which is then answered. */
 Q_INVOKABLE QString editTyped(const QString &id,const QString &text,const QString &was,const QString &page={});
 Q_INVOKABLE void trashDocument(const QString &id);
 Q_INVOKABLE QVariantMap libraryOrder() const;
 Q_INVOKABLE bool saveLibraryOrder(const QVariantMap &order);
 Q_INVOKABLE void emptyTrash(const QVariantList &observed);
 Q_INVOKABLE void restoreDocument(const QString &id);
 Q_INVOKABLE void importPdf(const QUrl &path);
 Q_INVOKABLE QImage pdfImage(const QString &page,int width,int height);
 Q_INVOKABLE void exportPdf(const QUrl &destination);
 // The first start: is there anyone here yet, what can they choose, and the notebooks they get.
 Q_INVOKABLE bool isNew()const;
 Q_INVOKABLE bool isEmpty()const;
 Q_INVOKABLE QVariantList workspaces()const;
 Q_INVOKABLE QVariantList welcomeArt()const;
 Q_INVOKABLE bool startWith(const QString &persona);
 /** The template a folder came from, empty for a folder of one's own. */
 Q_INVOKABLE QString folderTemplate(const QString &folder)const;
 Q_INVOKABLE bool duplicateStructure(const QString &folder,bool original=false);
 Q_INVOKABLE QString insertImage(const QString &page,const QUrl &source);
  QString rootPath()const{return root_.absolutePath();}
  void switchRoot(const QString &path);
  /** Signed out. With no notebook left, there or here, it starts from the beginning. */
  void leaveAccount(const QString &local);
  void reload();
signals:
 void strokeAppended(const QString &page,const QVariantMap &stroke);
 void libraryOrderChanged(); void changed(); void inkChanged(const QString &page); void errorChanged(); void pdfRequested(const QString &id);
private:
 QDir root_; QString active_,error_,selectedFolder_,search_; qint64 clock_=0;
 Reducer reducer_; std::unique_ptr<PdfDocument> pdf_; QJsonArray folderEvents_; QMap<QString,QJsonObject> folderMap_; QMap<QString,QString> unlocked_; bool folderCatalogOk_=true;
 QSet<QString> broken_;
 QMap<QString,QJsonArray> events_; QMap<QString,QJsonObject> docs_;
 struct InkPage {
  QJsonArray ops;
  QSet<QString> used;
  qint64 points=0;
  double lastTime=-1;
  QString lastId;
  void include(const QJsonObject &op);
 };
 QMap<QString,InkPage> ink_; QMap<QString,QList<NoteStore::Row>> inkRows_; QStringList inkLru_; QMap<QString,QList<QJsonArray>> history_;
 QString inkKey(const QString &page)const; QString inkAuthority()const; QString originalPath(const QJsonObject &doc)const; QJsonObject reduce(const QJsonArray &);
 bool readable(const QJsonObject &)const; bool folderReadable(const QString &)const;
 bool folderEvent(const QString &kind,const QString &id,const QString &name);
 bool make(const QJsonObject &plan,bool starters);
 /** The object as it is painted: a typed note with its lines. */
 QVariantMap shown(const QJsonObject &object)const;
 QJsonObject blankPage(const QJsonObject &after)const;
 /** Saves a typed note at the height its words need. What is too long for its page goes on to the next. */
 bool saveText(QJsonObject note,bool fresh);
 QString pageWithRoom(QString page,double top,double height,double &y);
 void finishStarters();
 QStringList halfMade_; // folders of notebooks that were being made when the tablet went off
 struct Thing {QString kind;QJsonObject value;};
 QJsonObject spaceRequest(const QString &page,double y,QStringList &ids,QList<Thing> &things);
 QString addPage(const QString &after);
 bool events(const QString &doc,const QList<QPair<QString,QJsonObject>> &list);
 bool takeBackSpace(const QJsonObject &entry);
 QHash<QString,QString> renamed_; // a stroke that moved has a new id; Undo of an earlier step finds it by this
 QString nowKnownAs(QString id)const{while(renamed_.contains(id))id=renamed_.value(id);return id;}
 bool write(const QString &path,const QByteArray &bytes);
 bool event(const QString &doc,const QString &kind,const QJsonObject &payload);
 bool commitInk(const QString &page,const QJsonArray &ops); QJsonArray pageOps(const QString &page);
 InkPage &loadInk(const QString &page);
 void fail(const QString &message);
};
