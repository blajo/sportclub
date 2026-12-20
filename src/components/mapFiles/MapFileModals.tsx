import { InboxOutlined } from '@ant-design/icons';
import { Alert, Checkbox, Form, Input, Modal, Progress, Upload, UploadFile } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { allowedFileExtensions, fileExtension, FileKind, fileKindTextNamespace, IMapFile } from './mapFilesApi';

const { TextArea } = Input;

// The modals are mounted by the parent only while open, so their form state
// starts fresh every time.

// ── Upload a new map or course file, or a new version of an existing one ──
export interface IUploadFormValues {
  name?: string;
  description?: string;
  comment?: string;
  force?: boolean;
}

interface IUploadMapFileModalProps {
  kind: FileKind;
  open: boolean;
  map?: IMapFile; // undefined = new file
  currentUserId: number;
  progress?: number; // undefined = not uploading
  onOk: (values: IUploadFormValues, file: File) => Promise<void>;
  onCancel: () => void;
}

export const UploadMapFileModal = ({
  kind,
  open,
  map,
  currentUserId,
  progress,
  onOk,
  onCancel
}: IUploadMapFileModalProps) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<IUploadFormValues>();
  const ns = fileKindTextNamespace[kind];
  const allowedExtensions = allowedFileExtensions[kind];
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [fileError, setFileError] = useState<string>();
  const uploading = progress !== undefined;
  const checkedOutByOther = map?.checkedOut && map.checkedOut.userId !== currentUserId ? map.checkedOut : undefined;
  const requiredExtension = map ? fileExtension(map.fileName) : undefined;

  const onSubmit = async () => {
    const values = await form.validateFields();
    const file = fileList[0]?.originFileObj;
    if (!file) {
      setFileError(t(`${ns}.NoFile` as const));
      return;
    }
    await onOk(values, file);
  };

  return (
    <Modal
      destroyOnHidden
      open={open}
      title={map ? `${t(`${ns}.UploadNewVersion` as const)} – ${map.name}` : t(`${ns}.UploadNewMap` as const)}
      okText={uploading ? t(`${ns}.Uploading` as const) : t('common.Save')}
      cancelText={t('common.Cancel')}
      confirmLoading={uploading}
      cancelButtonProps={{ disabled: uploading }}
      closable={!uploading}
      maskClosable={!uploading}
      onOk={onSubmit}
      onCancel={onCancel}
    >
      <Form form={form} layout="vertical" disabled={uploading}>
        {!map ? (
          <>
            <Form.Item name="name" label={t(`${ns}.Name` as const)} rules={[{ required: true, whitespace: true }]}>
              <Input maxLength={255} />
            </Form.Item>
            <Form.Item name="description" label={t(`${ns}.Description` as const)}>
              <TextArea rows={2} />
            </Form.Item>
          </>
        ) : null}
        <Form.Item
          required
          label={t(`${ns}.File` as const)}
          validateStatus={fileError ? 'error' : undefined}
          help={fileError}
        >
          <Upload.Dragger
            fileList={fileList}
            maxCount={1}
            multiple={false}
            accept={(requiredExtension ? [requiredExtension] : allowedExtensions).map(e => '.' + e).join(',')}
            beforeUpload={file => {
              const extension = fileExtension(file.name);
              if (requiredExtension && extension !== requiredExtension) {
                setFileError(t(`${ns}.SameFileType` as const, { ext: requiredExtension }));
                return Upload.LIST_IGNORE;
              }
              if (!allowedExtensions.includes(extension)) {
                setFileError(t(`${ns}.AllowedTypes` as const, { types: allowedExtensions.join(', ') }));
                return Upload.LIST_IGNORE;
              }
              setFileError(undefined);
              return false; // Keep the file locally, it is sent on save
            }}
            onChange={({ fileList: newFileList }) => setFileList(newFileList.slice(-1))}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">{t(`${ns}.SelectFile` as const)}</p>
            <p className="ant-upload-hint">
              {requiredExtension
                ? t(`${ns}.SameFileType` as const, { ext: requiredExtension })
                : t(`${ns}.AllowedTypes` as const, { types: allowedExtensions.join(', ') })}
            </p>
          </Upload.Dragger>
        </Form.Item>
        <Form.Item name="comment" label={t(`${ns}.VersionComment` as const)}>
          <TextArea rows={2} maxLength={1000} />
        </Form.Item>
        {checkedOutByOther ? (
          <Form.Item
            name="force"
            valuePropName="checked"
            rules={[
              {
                validator: (_, value) =>
                  value
                    ? Promise.resolve()
                    : Promise.reject(new Error(t(`${ns}.CheckedOutBy` as const, { name: checkedOutByOther.userName })))
              }
            ]}
          >
            <Checkbox>{t(`${ns}.ForceUpload` as const, { name: checkedOutByOther.userName })}</Checkbox>
          </Form.Item>
        ) : null}
      </Form>
      {uploading ? <Progress percent={progress} status="active" /> : null}
    </Modal>
  );
};

// ── Check out a map or course file for revision ──
interface ICheckoutMapFileModalProps {
  kind: FileKind;
  open: boolean;
  map?: IMapFile;
  loading: boolean;
  onOk: (comment?: string) => Promise<void>;
  onCancel: () => void;
}

export const CheckoutMapFileModal = ({ kind, open, map, loading, onOk, onCancel }: ICheckoutMapFileModalProps) => {
  const { t } = useTranslation();
  const ns = fileKindTextNamespace[kind];
  const [form] = Form.useForm<{ comment?: string }>();

  return (
    <Modal
      destroyOnHidden
      open={open}
      title={t(`${ns}.CheckoutTitle` as const, { name: map?.name ?? '' })}
      okText={t(`${ns}.Checkout` as const)}
      cancelText={t('common.Cancel')}
      confirmLoading={loading}
      onOk={async () => {
        const { comment } = await form.validateFields();
        await onOk(comment);
      }}
      onCancel={onCancel}
    >
      <Alert showIcon type="info" title={t(`${ns}.CheckoutInfo` as const)} style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical">
        <Form.Item name="comment" label={t(`${ns}.CheckoutComment` as const)}>
          <TextArea rows={2} maxLength={1000} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ── Edit name and description, or name a file to start version control of ──
export interface IEditFormValues {
  name: string;
  description?: string;
}

interface IEditMapFileModalProps {
  kind: FileKind;
  open: boolean;
  title: string;
  initialValues?: IEditFormValues;
  loading: boolean;
  onOk: (values: IEditFormValues) => Promise<void>;
  onCancel: () => void;
}

export const EditMapFileModal = ({
  kind,
  open,
  title,
  initialValues,
  loading,
  onOk,
  onCancel
}: IEditMapFileModalProps) => {
  const { t } = useTranslation();
  const ns = fileKindTextNamespace[kind];
  const [form] = Form.useForm<IEditFormValues>();

  return (
    <Modal
      destroyOnHidden
      open={open}
      title={title}
      okText={t('common.Save')}
      cancelText={t('common.Cancel')}
      confirmLoading={loading}
      onOk={async () => await onOk(await form.validateFields())}
      onCancel={onCancel}
    >
      <Form form={form} layout="vertical" initialValues={initialValues}>
        <Form.Item name="name" label={t(`${ns}.Name` as const)} rules={[{ required: true, whitespace: true }]}>
          <Input maxLength={255} />
        </Form.Item>
        <Form.Item name="description" label={t(`${ns}.Description` as const)}>
          <TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
