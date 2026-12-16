const executeScene = async (locationId: string, sceneId: string): Promise<Response> => await fetch(`${process.env.CLIENT_BUILDTIME_APISERVER_URL}/location/${locationId}/scenes/${sceneId}`, {
  method: 'POST'
});

export default executeScene;
