import { InboxOutlined } from '@ant-design/icons';
import { Alert, Checkbox, Form, Input, Modal, Progress, Upload, UploadFile } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { allowedMapFileExtensions, fileExtension, IMapFile } from './mapFilesApi';

const { TextArea } = Input;

// The modals are mounted by the parent only while open, so their form state
// starts fresh every time.

// ── Upload a new map, or a new version of an existing map ──
export interface IUploadFormValues {
  name?: string;
  description?: string;
  comment?: string;
  force?: boolean;
}

interface IUploadMapFileModalProps {
  open: boolean;
  map?: IMapFile; // undefined = new map
  currentUserId: number;
  progress?: number; // undefined = not uploading
  onOk: (values: IUploadFormValues, file: File) => Promise<void>;
  onCancel: () => void;
}

export const UploadMapFileModal = ({
  open,
  map,
  currentUserId,
  progress,
  onOk,
  onCancel
}: IUploadMapFileModalProps) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<IUploadFormValues>();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [fileError, setFileError] = useState<string>();
  const uploading = progress !== undefined;
  const checkedOutByOther = map?.checkedOut && map.checkedOut.userId !== currentUserId ? map.checkedOut : undefined;
  const requiredExtension = map ? fileExtension(map.fileName) : undefined;

  const onSubmit = async () => {
    const values = await form.validateFields();
    const file = fileList[0]?.originFileObj;
    if (!file) {
      setFileError(t('mapfiles.NoFile'));
      return;
    }
    await onOk(values, file);
  };

  return (
    <Modal
      destroyOnHidden
      open={open}
      title={map ? `${t('mapfiles.UploadNewVersion')} – ${map.name}` : t('mapfiles.UploadNewMap')}
      okText={uploading ? t('mapfiles.Uploading') : t('common.Save')}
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
            <Form.Item name="name" label={t('mapfiles.Name')} rules={[{ required: true, whitespace: true }]}>
              <Input maxLength={255} />
            </Form.Item>
            <Form.Item name="description" label={t('mapfiles.Description')}>
              <TextArea rows={2} />
            </Form.Item>
          </>
        ) : null}
        <Form.Item
          required
          label={t('mapfiles.File')}
          validateStatus={fileError ? 'error' : undefined}
          help={fileError}
        >
          <Upload.Dragger
            fileList={fileList}
            maxCount={1}
            multiple={false}
            accept={(requiredExtension ? [requiredExtension] : allowedMapFileExtensions).map(e => '.' + e).join(',')}
            beforeUpload={file => {
              const extension = fileExtension(file.name);
              if (requiredExtension && extension !== requiredExtension) {
                setFileError(t('mapfiles.SameFileType', { ext: requiredExtension }));
                return Upload.LIST_IGNORE;
              }
              if (!allowedMapFileExtensions.includes(extension)) {
                setFileError(t('mapfiles.AllowedTypes', { types: allowedMapFileExtensions.join(', ') }));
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
            <p className="ant-upload-text">{t('mapfiles.SelectFile')}</p>
            <p className="ant-upload-hint">
              {requiredExtension
                ? t('mapfiles.SameFileType', { ext: requiredExtension })
                : t('mapfiles.AllowedTypes', { types: allowedMapFileExtensions.join(', ') })}
            </p>
          </Upload.Dragger>
        </Form.Item>
        <Form.Item name="comment" label={t('mapfiles.VersionComment')}>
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
                    : Promise.reject(new Error(t('mapfiles.CheckedOutBy', { name: checkedOutByOther.userName })))
              }
            ]}
          >
            <Checkbox>{t('mapfiles.ForceUpload', { name: checkedOutByOther.userName })}</Checkbox>
          </Form.Item>
        ) : null}
      </Form>
      {uploading ? <Progress percent={progress} status="active" /> : null}
    </Modal>
  );
};

// ── Check out a map for revision ──
interface ICheckoutMapFileModalProps {
  open: boolean;
  map?: IMapFile;
  loading: boolean;
  onOk: (comment?: string) => Promise<void>;
  onCancel: () => void;
}

export const CheckoutMapFileModal = ({ open, map, loading, onOk, onCancel }: ICheckoutMapFileModalProps) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<{ comment?: string }>();

  return (
    <Modal
      destroyOnHidden
      open={open}
      title={t('mapfiles.CheckoutTitle', { name: map?.name ?? '' })}
      okText={t('mapfiles.Checkout')}
      cancelText={t('common.Cancel')}
      confirmLoading={loading}
      onOk={async () => {
        const { comment } = await form.validateFields();
        await onOk(comment);
      }}
      onCancel={onCancel}
    >
      <Alert showIcon type="info" title={t('mapfiles.CheckoutInfo')} style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical">
        <Form.Item name="comment" label={t('mapfiles.CheckoutComment')}>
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
  open: boolean;
  title: string;
  initialValues?: IEditFormValues;
  loading: boolean;
  onOk: (values: IEditFormValues) => Promise<void>;
  onCancel: () => void;
}

export const EditMapFileModal = ({ open, title, initialValues, loading, onOk, onCancel }: IEditMapFileModalProps) => {
  const { t } = useTranslation();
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
        <Form.Item name="name" label={t('mapfiles.Name')} rules={[{ required: true, whitespace: true }]}>
          <Input maxLength={255} />
        </Form.Item>
        <Form.Item name="description" label={t('mapfiles.Description')}>
          <TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
