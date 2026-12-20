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
  FileKind,
  fileKindTextNamespace,
  formatFileSize,
  IMapFile,
  IMapFilesResponse,
  IMapFileVersion,
  IUntrackedMapFile,
  MapFileAction,
  postMapFilesJson,
  uploadMapFile,
  withFileKind
} from './mapFilesApi';

const { Title, Paragraph, Text } = Typography;

type ModalState =
  | { type: 'upload'; map?: IMapFile }
  | { type: 'checkout'; map: IMapFile }
  | { type: 'edit'; map: IMapFile }
  | { type: 'import'; file: IUntrackedMapFile };

interface IMapFilesProps {
  // map = kartfiler, course = banfiler. Both use the MapFiles module's URLs.
  kind?: FileKind;
}

const MapFiles = observer(({ kind = 'map' }: IMapFilesProps) => {
  const { t } = useTranslation();
  const ns = fileKindTextNamespace[kind];
  const { clubModel, sessionModel } = useMobxStore();
  const [messageApi, contextHolder] = message.useMessage();
  const [data, setData] = useState<IMapFilesResponse>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>();
  const [modalState, setModalState] = useState<ModalState>();
  const moduleConfig = clubModel.module('MapFiles');
  const queryUrl = moduleConfig?.queryUrl ? withFileKind(moduleConfig.queryUrl, kind) : undefined;
  const updateUrl = moduleConfig?.updateUrl ? withFileKind(moduleConfig.updateUrl, kind) : undefined;
  const addUrl = moduleConfig?.addUrl ? withFileKind(moduleConfig.addUrl, kind) : undefined;
  const deleteUrl = moduleConfig?.deleteUrl ? withFileKind(moduleConfig.deleteUrl, kind) : undefined;
  const downloadUrl = moduleConfig?.downloadUrl ? withFileKind(moduleConfig.downloadUrl, kind) : undefined;
  const loggedIn = sessionModel.loggedIn;
  const authorizationHeader = sessionModel.authorizationHeader;

  const isAdmin = data?.isAdmin ?? false;
  const canEdit = data?.canEdit ?? isAdmin;
  const currentUserId = data?.userId ?? 0;

  const showError = useCallback(
    (error: unknown) => {
      messageApi.error(error instanceof Error ? error.message : String(error));
    },
    [messageApi]
  );

  const reload = useCallback(async () => {
    if (!queryUrl || !loggedIn) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setData(await postMapFilesJson<IMapFilesResponse>(queryUrl, {}, authorizationHeader));
    } catch (error) {
      showError(error);
    } finally {
      setLoading(false);
    }
  }, [authorizationHeader, loggedIn, queryUrl, showError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const runAction = useCallback(
    async (request: MapFileAction, successMessage: string) => {
      if (!updateUrl) return false;
      try {
        setBusy(true);
        await postMapFilesJson(updateUrl, request, authorizationHeader);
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
    [authorizationHeader, messageApi, updateUrl, reload, showError]
  );

  const download = useCallback(
    async (map: IMapFile, version: number) => {
      if (!downloadUrl) return;
      try {
        await downloadMapFile(downloadUrl, map, version, authorizationHeader);
      } catch (error) {
        showError(error);
      }
    },
    [authorizationHeader, downloadUrl, showError]
  );

  const onUpload = useCallback(
    async (values: IUploadFormValues, file: File) => {
      if (!addUrl || modalState?.type !== 'upload') return;
      try {
        setUploadProgress(0);
        const result = await uploadMapFile(
          addUrl,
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
        messageApi.success(t(`${ns}.Uploaded` as const, { version: result.version }));
        setModalState(undefined);
      } catch (error) {
        showError(error);
      } finally {
        setUploadProgress(undefined);
        await reload();
      }
    },
    [authorizationHeader, messageApi, modalState, addUrl, reload, showError, ns, t]
  );

  const onCheckout = useCallback(
    async (comment?: string) => {
      if (modalState?.type !== 'checkout') return;
      const map = modalState.map;
      if (await runAction({ action: 'checkout', mapId: map.mapId, comment }, t(`${ns}.CheckedOut` as const))) {
        setModalState(undefined);
        await download(map, map.currentVersion);
      }
    },
    [download, modalState, runAction, ns, t]
  );

  const onEdit = useCallback(
    async ({ name, description }: IEditFormValues) => {
      if (modalState?.type === 'edit') {
        if (
          await runAction({ action: 'edit', mapId: modalState.map.mapId, name, description }, t(`${ns}.Saved` as const))
        )
          setModalState(undefined);
      } else if (modalState?.type === 'import') {
        if (
          await runAction(
            { action: 'import', fileName: modalState.file.fileName, name, description },
            t(`${ns}.Imported` as const)
          )
        )
          setModalState(undefined);
      }
    },
    [modalState, runAction, ns, t]
  );

  const onDelete = useCallback(
    async (map: IMapFile) => {
      if (!deleteUrl) return;
      try {
        setBusy(true);
        await postMapFilesJson(deleteUrl, { mapId: map.mapId }, authorizationHeader);
        messageApi.success(t(`${ns}.Deleted` as const));
      } catch (error) {
        showError(error);
      } finally {
        setBusy(false);
        await reload();
      }
    },
    [authorizationHeader, messageApi, deleteUrl, reload, showError, ns, t]
  );

  const columns = useMemo(
    (): TableColumnsType<IMapFile> => [
      {
        title: t(`${ns}.Name` as const),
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
        title: t(`${ns}.File` as const),
        dataIndex: 'fileName',
        key: 'fileName',
        responsive: ['md']
      },
      {
        title: t(`${ns}.Version` as const),
        dataIndex: 'currentVersion',
        key: 'currentVersion',
        render: (version: number) => `v${version}`
      },
      {
        title: t(`${ns}.LatestChange` as const),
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
        title: t(`${ns}.Status` as const),
        key: 'status',
        render: (_, map) =>
          map.checkedOut ? (
            <Tooltip title={map.checkedOut.comment}>
              <Tag color={map.checkedOut.userId === currentUserId ? 'blue' : 'orange'}>
                {map.checkedOut.userId === currentUserId
                  ? t(`${ns}.CheckedOutByYou` as const)
                  : t(`${ns}.CheckedOutBy` as const, { name: map.checkedOut.userName })}
              </Tag>
              <div>
                <Text type="secondary">{t(`${ns}.CheckedOutSince` as const, { date: map.checkedOut.date })}</Text>
              </div>
            </Tooltip>
          ) : (
            <Tag color="green">{t(`${ns}.Available` as const)}</Tag>
          )
      },
      {
        title: t(`${ns}.Actions` as const),
        key: 'actions',
        render: (_, map) => (
          <Space wrap size="small">
            <Button
              size="small"
              icon={<MaterialIcon icon="download" fontSize={14} />}
              onClick={() => download(map, map.currentVersion)}
            >
              {t(`${ns}.Download` as const)}
            </Button>
            {!map.checkedOut ? (
              <Button size="small" disabled={busy} onClick={() => setModalState({ type: 'checkout', map })}>
                {t(`${ns}.Checkout` as const)}
              </Button>
            ) : map.checkedOut.userId === currentUserId || canEdit ? (
              <Popconfirm
                title={t(`${ns}.ConfirmUndoCheckout` as const)}
                okText={t('common.Yes')}
                cancelText={t('common.No')}
                onConfirm={() =>
                  runAction({ action: 'undoCheckout', mapId: map.mapId }, t(`${ns}.CheckoutUndone` as const))
                }
              >
                <Button size="small" disabled={busy}>
                  {t(`${ns}.UndoCheckout` as const)}
                </Button>
              </Popconfirm>
            ) : null}
            {canEdit ? (
              <>
                <Button
                  size="small"
                  type="primary"
                  icon={<MaterialIcon icon="cloud-upload" fontSize={14} />}
                  disabled={busy}
                  onClick={() => setModalState({ type: 'upload', map })}
                >
                  {t(`${ns}.UploadNewVersion` as const)}
                </Button>
                <Button
                  size="small"
                  icon={<MaterialIcon icon="edit" fontSize={14} />}
                  disabled={busy}
                  onClick={() => setModalState({ type: 'edit', map })}
                >
                  {t(`${ns}.Edit` as const)}
                </Button>
              </>
            ) : null}
            {isAdmin ? (
              <Popconfirm
                title={t(`${ns}.ConfirmDelete` as const)}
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
                  title={t(`${ns}.Delete` as const)}
                />
              </Popconfirm>
            ) : null}
          </Space>
        )
      }
    ],
    [busy, canEdit, currentUserId, download, isAdmin, onDelete, runAction, ns, t]
  );

  const versionColumns = useCallback(
    (map: IMapFile): TableColumnsType<IMapFileVersion> => [
      {
        title: t(`${ns}.Version` as const),
        dataIndex: 'version',
        key: 'version',
        render: (version: number) => (
          <>
            v{version} {version === map.currentVersion ? <Tag color="green">{t(`${ns}.Current` as const)}</Tag> : null}
          </>
        )
      },
      { title: t(`${ns}.Date` as const), dataIndex: 'createdDate', key: 'createdDate' },
      { title: t(`${ns}.By` as const), dataIndex: 'createdByName', key: 'createdByName' },
      { title: t(`${ns}.Comment` as const), dataIndex: 'comment', key: 'comment' },
      {
        title: t(`${ns}.Size` as const),
        dataIndex: 'fileSize',
        key: 'fileSize',
        responsive: ['md'],
        render: (size: number) => formatFileSize(size)
      },
      {
        title: t(`${ns}.Actions` as const),
        key: 'actions',
        render: (_, version) => (
          <Space size="small">
            <Button
              size="small"
              icon={<MaterialIcon icon="download" fontSize={14} />}
              onClick={() => download(map, version.version)}
            >
              {t(`${ns}.Download` as const)}
            </Button>
            {canEdit && version.version !== map.currentVersion ? (
              <Popconfirm
                title={t(`${ns}.ConfirmRestore` as const, { version: version.version })}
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
                    t(`${ns}.Restored` as const, { version: version.version })
                  )
                }
              >
                <Button size="small" icon={<MaterialIcon icon="rollback" fontSize={14} />} disabled={busy}>
                  {t(`${ns}.Restore` as const)}
                </Button>
              </Popconfirm>
            ) : null}
          </Space>
        )
      }
    ],
    [busy, canEdit, currentUserId, download, runAction, ns, t]
  );

  const untrackedColumns = useMemo(
    (): TableColumnsType<IUntrackedMapFile> => [
      { title: t(`${ns}.File` as const), dataIndex: 'fileName', key: 'fileName' },
      {
        title: t(`${ns}.Size` as const),
        dataIndex: 'fileSize',
        key: 'fileSize',
        render: (size: number) => formatFileSize(size)
      },
      { title: t(`${ns}.Modified` as const), dataIndex: 'modifiedDate', key: 'modifiedDate' },
      {
        title: t(`${ns}.Actions` as const),
        key: 'actions',
        render: (_, file) => (
          <Button
            size="small"
            disabled={busy || !file.canImport}
            onClick={() => setModalState({ type: 'import', file })}
          >
            {t(`${ns}.StartVersionControl` as const)}
          </Button>
        )
      }
    ],
    [busy, ns, t]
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

  if (!queryUrl) {
    return <Alert showIcon type="error" title={t(`${ns}.MissingConfig` as const)} />;
  }
  if (!loggedIn) {
    return <Alert showIcon type="warning" title={t(`${ns}.LoginRequired` as const)} />;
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
          {t(`${ns}.Title` as const)}
        </Title>
        {canEdit ? (
          <Button
            type="primary"
            icon={<MaterialIcon icon="cloud-upload" fontSize={16} />}
            onClick={() => setModalState({ type: 'upload' })}
          >
            {t(`${ns}.UploadNewMap` as const)}
          </Button>
        ) : null}
      </Space>
      <Paragraph type="secondary" style={{ marginTop: 8 }}>
        {t(`${ns}.Intro` as const)} {!canEdit ? t(`${ns}.AdminOnly` as const) : null}
      </Paragraph>
      <Table<IMapFile>
        rowKey="mapId"
        size="small"
        loading={loading || busy}
        columns={columns}
        dataSource={data?.maps ?? []}
        pagination={false}
        locale={{ emptyText: t(`${ns}.NoMaps` as const) }}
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
      {canEdit && data && data.untrackedFiles.length > 0 ? (
        <>
          <Title level={5} style={{ marginTop: 24 }}>
            {t(`${ns}.UntrackedTitle` as const)}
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
          kind={kind}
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
          kind={kind}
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
        kind={kind}
        open={modalState?.type === 'edit' || modalState?.type === 'import'}
        title={
          modalState?.type === 'import'
            ? `${t(`${ns}.StartVersionControl` as const)} – ${modalState.file.fileName}`
            : modalState?.type === 'edit'
              ? `${t(`${ns}.Edit` as const)} – ${modalState.map.name}`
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
