import {
  Alert,
  Button,
  message,
  Popconfirm,
  Space,
  Spin,
  Table,
  TableColumnsType,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMobxStore } from '../../utils/mobxStore';
import MaterialIcon from '../materialIcon/MaterialIcon';
import { SpinnerDiv } from '../styled/styled';
import {
  CheckoutMapFileModal,
  EditMapFileModal,
  IEditFormValues,
  IUploadFormValues,
  UploadMapFileModal
} from './MapFileModals';
import {
  downloadMapFile,
  formatFileSize,
  IMapFile,
  IMapFilesResponse,
  IMapFileVersion,
  IUntrackedMapFile,
  MapFileAction,
  postMapFilesJson,
  uploadMapFile
} from './mapFilesApi';

const { Title, Paragraph, Text } = Typography;

type ModalState =
  | { type: 'upload'; map?: IMapFile }
  | { type: 'checkout'; map: IMapFile }
  | { type: 'edit'; map: IMapFile }
  | { type: 'import'; file: IUntrackedMapFile };

const MapFiles = observer(() => {
  const { t } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const [messageApi, contextHolder] = message.useMessage();
  const [data, setData] = useState<IMapFilesResponse>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>();
  const [modalState, setModalState] = useState<ModalState>();
  const moduleConfig = clubModel.module('MapFiles');
  const loggedIn = sessionModel.loggedIn;
  const authorizationHeader = sessionModel.authorizationHeader;

  const isAdmin = data?.isAdmin ?? false;
  const currentUserId = data?.userId ?? 0;

  const showError = useCallback(
    (error: unknown) => {
      messageApi.error(error instanceof Error ? error.message : String(error));
    },
    [messageApi]
  );

  const reload = useCallback(async () => {
    if (!moduleConfig?.queryUrl || !loggedIn) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setData(await postMapFilesJson<IMapFilesResponse>(moduleConfig.queryUrl, {}, authorizationHeader));
    } catch (error) {
      showError(error);
    } finally {
      setLoading(false);
    }
  }, [authorizationHeader, loggedIn, moduleConfig?.queryUrl, showError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const runAction = useCallback(
    async (request: MapFileAction, successMessage: string) => {
      if (!moduleConfig?.updateUrl) return false;
      try {
        setBusy(true);
        await postMapFilesJson(moduleConfig.updateUrl, request, authorizationHeader);
        messageApi.success(successMessage);
        return true;
      } catch (error) {
        showError(error);
        return false;
      } finally {
        setBusy(false);
        await reload();
      }
    },
    [authorizationHeader, messageApi, moduleConfig?.updateUrl, reload, showError]
  );

  const download = useCallback(
    async (map: IMapFile, version: number) => {
      if (!moduleConfig?.downloadUrl) return;
      try {
        await downloadMapFile(moduleConfig.downloadUrl, map, version, authorizationHeader);
      } catch (error) {
        showError(error);
      }
    },
    [authorizationHeader, moduleConfig?.downloadUrl, showError]
  );

  const onUpload = useCallback(
    async (values: IUploadFormValues, file: File) => {
      if (!moduleConfig?.addUrl || modalState?.type !== 'upload') return;
      try {
        setUploadProgress(0);
        const result = await uploadMapFile(
          moduleConfig.addUrl,
          {
            mapId: modalState.map?.mapId ?? -1,
            file,
            name: values.name?.trim(),
            description: values.description,
            comment: values.comment,
            force: values.force
          },
          authorizationHeader,
          setUploadProgress
        );
        messageApi.success(t('mapfiles.Uploaded', { version: result.version }));
        setModalState(undefined);
      } catch (error) {
        showError(error);
      } finally {
        setUploadProgress(undefined);
        await reload();
      }
    },
    [authorizationHeader, messageApi, modalState, moduleConfig?.addUrl, reload, showError, t]
  );

  const onCheckout = useCallback(
    async (comment?: string) => {
      if (modalState?.type !== 'checkout') return;
      const map = modalState.map;
      if (await runAction({ action: 'checkout', mapId: map.mapId, comment }, t('mapfiles.CheckedOut'))) {
        setModalState(undefined);
        await download(map, map.currentVersion);
      }
    },
    [download, modalState, runAction, t]
  );

  const onEdit = useCallback(
    async ({ name, description }: IEditFormValues) => {
      if (modalState?.type === 'edit') {
        if (await runAction({ action: 'edit', mapId: modalState.map.mapId, name, description }, t('mapfiles.Saved')))
          setModalState(undefined);
      } else if (modalState?.type === 'import') {
        if (
          await runAction(
            { action: 'import', fileName: modalState.file.fileName, name, description },
            t('mapfiles.Imported')
          )
        )
          setModalState(undefined);
      }
    },
    [modalState, runAction, t]
  );

  const onDelete = useCallback(
    async (map: IMapFile) => {
      if (!moduleConfig?.deleteUrl) return;
      try {
        setBusy(true);
        await postMapFilesJson(moduleConfig.deleteUrl, { mapId: map.mapId }, authorizationHeader);
        messageApi.success(t('mapfiles.Deleted'));
      } catch (error) {
        showError(error);
      } finally {
        setBusy(false);
        await reload();
      }
    },
    [authorizationHeader, messageApi, moduleConfig?.deleteUrl, reload, showError, t]
  );

  const columns = useMemo(
    (): TableColumnsType<IMapFile> => [
      {
        title: t('mapfiles.Name'),
        dataIndex: 'name',
        key: 'name',
        sorter: (a, b) => a.name.localeCompare(b.name),
        render: (_, map) => (
          <>
            <Text strong>{map.name}</Text>
            {map.description ? (
              <div>
                <Text type="secondary">{map.description}</Text>
              </div>
            ) : null}
          </>
        )
      },
      {
        title: t('mapfiles.File'),
        dataIndex: 'fileName',
        key: 'fileName',
        responsive: ['md']
      },
      {
        title: t('mapfiles.Version'),
        dataIndex: 'currentVersion',
        key: 'currentVersion',
        render: (version: number) => `v${version}`
      },
      {
        title: t('mapfiles.LatestChange'),
        key: 'latestChange',
        responsive: ['lg'],
        render: (_, map) => {
          const latest = map.versions[0];
          return latest ? (
            <>
              {latest.createdDate}
              <div>
                <Text type="secondary">{latest.createdByName}</Text>
              </div>
            </>
          ) : null;
        }
      },
      {
        title: t('mapfiles.Status'),
        key: 'status',
        render: (_, map) =>
          map.checkedOut ? (
            <Tooltip title={map.checkedOut.comment}>
              <Tag color={map.checkedOut.userId === currentUserId ? 'blue' : 'orange'}>
                {map.checkedOut.userId === currentUserId
                  ? t('mapfiles.CheckedOutByYou')
                  : t('mapfiles.CheckedOutBy', { name: map.checkedOut.userName })}
              </Tag>
              <div>
                <Text type="secondary">{t('mapfiles.CheckedOutSince', { date: map.checkedOut.date })}</Text>
              </div>
            </Tooltip>
          ) : (
            <Tag color="green">{t('mapfiles.Available')}</Tag>
          )
      },
      {
        title: t('mapfiles.Actions'),
        key: 'actions',
        render: (_, map) => (
          <Space wrap size="small">
            <Button
              size="small"
              icon={<MaterialIcon icon="download" fontSize={14} />}
              onClick={() => download(map, map.currentVersion)}
            >
              {t('mapfiles.Download')}
            </Button>
            {!map.checkedOut ? (
              <Button size="small" disabled={busy} onClick={() => setModalState({ type: 'checkout', map })}>
                {t('mapfiles.Checkout')}
              </Button>
            ) : map.checkedOut.userId === currentUserId || isAdmin ? (
              <Popconfirm
                title={t('mapfiles.ConfirmUndoCheckout')}
                okText={t('common.Yes')}
                cancelText={t('common.No')}
                onConfirm={() => runAction({ action: 'undoCheckout', mapId: map.mapId }, t('mapfiles.CheckoutUndone'))}
              >
                <Button size="small" disabled={busy}>
                  {t('mapfiles.UndoCheckout')}
                </Button>
              </Popconfirm>
            ) : null}
            {isAdmin ? (
              <>
                <Button
                  size="small"
                  type="primary"
                  icon={<MaterialIcon icon="cloud-upload" fontSize={14} />}
                  disabled={busy}
                  onClick={() => setModalState({ type: 'upload', map })}
                >
                  {t('mapfiles.UploadNewVersion')}
                </Button>
                <Button
                  size="small"
                  icon={<MaterialIcon icon="edit" fontSize={14} />}
                  disabled={busy}
                  onClick={() => setModalState({ type: 'edit', map })}
                >
                  {t('mapfiles.Edit')}
                </Button>
                <Popconfirm
                  title={t('mapfiles.ConfirmDelete')}
                  okText={t('common.Yes')}
                  cancelText={t('common.No')}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => onDelete(map)}
                >
                  <Button
                    danger
                    size="small"
                    icon={<MaterialIcon icon="delete" fontSize={14} />}
                    disabled={busy}
                    title={t('mapfiles.Delete')}
                  />
                </Popconfirm>
              </>
            ) : null}
          </Space>
        )
      }
    ],
    [busy, currentUserId, download, isAdmin, onDelete, runAction, t]
  );

  const versionColumns = useCallback(
    (map: IMapFile): TableColumnsType<IMapFileVersion> => [
      {
        title: t('mapfiles.Version'),
        dataIndex: 'version',
        key: 'version',
        render: (version: number) => (
          <>
            v{version} {version === map.currentVersion ? <Tag color="green">{t('mapfiles.Current')}</Tag> : null}
          </>
        )
      },
      { title: t('mapfiles.Date'), dataIndex: 'createdDate', key: 'createdDate' },
      { title: t('mapfiles.By'), dataIndex: 'createdByName', key: 'createdByName' },
      { title: t('mapfiles.Comment'), dataIndex: 'comment', key: 'comment' },
      {
        title: t('mapfiles.Size'),
        dataIndex: 'fileSize',
        key: 'fileSize',
        responsive: ['md'],
        render: (size: number) => formatFileSize(size)
      },
      {
        title: t('mapfiles.Actions'),
        key: 'actions',
        render: (_, version) => (
          <Space size="small">
            <Button
              size="small"
              icon={<MaterialIcon icon="download" fontSize={14} />}
              onClick={() => download(map, version.version)}
            >
              {t('mapfiles.Download')}
            </Button>
            {isAdmin && version.version !== map.currentVersion ? (
              <Popconfirm
                title={t('mapfiles.ConfirmRestore', { version: version.version })}
                okText={t('common.Yes')}
                cancelText={t('common.No')}
                onConfirm={() =>
                  runAction(
                    {
                      action: 'restore',
                      mapId: map.mapId,
                      version: version.version,
                      force: !!map.checkedOut && map.checkedOut.userId !== currentUserId
                    },
                    t('mapfiles.Restored', { version: version.version })
                  )
                }
              >
                <Button size="small" icon={<MaterialIcon icon="rollback" fontSize={14} />} disabled={busy}>
                  {t('mapfiles.Restore')}
                </Button>
              </Popconfirm>
            ) : null}
          </Space>
        )
      }
    ],
    [busy, currentUserId, download, isAdmin, runAction, t]
  );

  const untrackedColumns = useMemo(
    (): TableColumnsType<IUntrackedMapFile> => [
      { title: t('mapfiles.File'), dataIndex: 'fileName', key: 'fileName' },
      {
        title: t('mapfiles.Size'),
        dataIndex: 'fileSize',
        key: 'fileSize',
        render: (size: number) => formatFileSize(size)
      },
      { title: t('mapfiles.Modified'), dataIndex: 'modifiedDate', key: 'modifiedDate' },
      {
        title: t('mapfiles.Actions'),
        key: 'actions',
        render: (_, file) => (
          <Button
            size="small"
            disabled={busy || !file.canImport}
            onClick={() => setModalState({ type: 'import', file })}
          >
            {t('mapfiles.StartVersionControl')}
          </Button>
        )
      }
    ],
    [busy, t]
  );

  const editInitialValues = useMemo(
    (): IEditFormValues | undefined =>
      modalState?.type === 'edit'
        ? { name: modalState.map.name, description: modalState.map.description ?? undefined }
        : modalState?.type === 'import'
          ? { name: modalState.file.fileName.replace(/\.[^.]+$/, '') }
          : undefined,
    [modalState]
  );

  if (!moduleConfig?.queryUrl) {
    return <Alert showIcon type="error" title={t('mapfiles.MissingConfig')} />;
  }
  if (!loggedIn) {
    return <Alert showIcon type="warning" title={t('mapfiles.LoginRequired')} />;
  }
  if (loading && !data) {
    return (
      <SpinnerDiv>
        <Spin size="large" />
      </SpinnerDiv>
    );
  }

  return (
    <>
      {contextHolder}
      <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
        <Title level={3} style={{ margin: 0 }}>
          {t('mapfiles.Title')}
        </Title>
        {isAdmin ? (
          <Button
            type="primary"
            icon={<MaterialIcon icon="cloud-upload" fontSize={16} />}
            onClick={() => setModalState({ type: 'upload' })}
          >
            {t('mapfiles.UploadNewMap')}
          </Button>
        ) : null}
      </Space>
      <Paragraph type="secondary" style={{ marginTop: 8 }}>
        {t('mapfiles.Intro')} {!isAdmin ? t('mapfiles.AdminOnly') : null}
      </Paragraph>
      <Table<IMapFile>
        rowKey="mapId"
        size="small"
        loading={loading || busy}
        columns={columns}
        dataSource={data?.maps ?? []}
        pagination={false}
        locale={{ emptyText: t('mapfiles.NoMaps') }}
        expandable={{
          expandedRowRender: map => (
            <Table<IMapFileVersion>
              rowKey="version"
              size="small"
              columns={versionColumns(map)}
              dataSource={map.versions}
              pagination={false}
            />
          )
        }}
      />
      {isAdmin && data && data.untrackedFiles.length > 0 ? (
        <>
          <Title level={5} style={{ marginTop: 24 }}>
            {t('mapfiles.UntrackedTitle')}
          </Title>
          <Table<IUntrackedMapFile>
            rowKey="fileName"
            size="small"
            columns={untrackedColumns}
            dataSource={data.untrackedFiles}
            pagination={false}
          />
        </>
      ) : null}
      {modalState?.type === 'upload' ? (
        <UploadMapFileModal
          open
          map={modalState.map}
          currentUserId={currentUserId}
          progress={uploadProgress}
          onOk={onUpload}
          onCancel={() => setModalState(undefined)}
        />
      ) : null}
      {modalState?.type === 'checkout' ? (
        <CheckoutMapFileModal
          open
          map={modalState.map}
          loading={busy}
          onOk={onCheckout}
          onCancel={() => setModalState(undefined)}
        />
      ) : null}
      <EditMapFileModal
        key={
          modalState?.type === 'edit'
            ? `edit${modalState.map.mapId}`
            : modalState?.type === 'import'
              ? `import${modalState.file.fileName}`
              : 'none'
        }
        open={modalState?.type === 'edit' || modalState?.type === 'import'}
        title={
          modalState?.type === 'import'
            ? `${t('mapfiles.StartVersionControl')} – ${modalState.file.fileName}`
            : modalState?.type === 'edit'
              ? `${t('mapfiles.Edit')} – ${modalState.map.name}`
              : ''
        }
        initialValues={editInitialValues}
        loading={busy}
        onOk={onEdit}
        onCancel={() => setModalState(undefined)}
      />
    </>
  );
});

export default MapFiles;
